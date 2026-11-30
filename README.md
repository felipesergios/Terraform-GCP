# Projeto A3 — IMD0419 Computação em Nuvem

**Simple API — gerência de clientes na nuvem.** API REST em Node.js/Express com autenticação JWT, executada em contêiner no **Cloud Run**, com banco **Cloud SQL MySQL** acessado por IP privado, senha no **Secret Manager** e toda a infraestrutura em **Terraform** com estado remoto no Cloud Storage.

> **Tema próprio.** A equipe tentou partir do código inicial da Reserva de Salas, encontrou erros ao executá-lo, reportou ao professor por e-mail e, sem resposta a tempo, seguiu com esta aplicação e infraestrutura. A decisão está registrada no [ONE-PAGER.md](ONE-PAGER.md) e no [ACOMPANHAMENTO.md](ACOMPANHAMENTO.md).

| Item | Valor |
|---|---|
| Equipe (Grupo 07) | Walter Araújo (20230046026), Felipe Sérgio (20210063119) |
| Padrão de arquitetura | **B — API + banco gerenciado** (Cloud Run + Cloud SQL + Secret Manager) |
| Extensão | **Front-end separado**: página estática no Cloud Storage (login e cadastro de clientes) consumindo a API no Cloud Run via CORS |
| Projeto GCP | `felipeufrn` |
| Região | `southamerica-east1` (São Paulo) para todos os recursos regionais |
| Código da API | imagem `felipesergios/simple-api` (fonte: `github.com/felipesergios/simpleAPI`) |
| URL pública | output `simple_api__url` do módulo `gcp_create_cloudrun_app` |

---

## 1. A aplicação

API de cadastro de clientes para uma pequena empresa (o banco se chama `erp`). Usuários internos fazem login e mantêm o cadastro de clientes.

| Método e rota | Autenticação | Função |
|---|---|---|
| `POST /login` | — | recebe `user` e `password`, valida com bcrypt na tabela `users` e devolve um JWT válido por 1 h |
| `POST /logout` | — | devolve `{auth:false, token:null}` (o token não é invalidado no servidor) |
| `GET /` | JWT | responde `OK` sem consultar o banco |
| `GET /costumers` | JWT | lista todos os clientes |
| `GET /costumers/:id` | JWT | consulta um cliente |
| `POST /costumers` | JWT | cria cliente (`full_name`, `address`, `born_date`, `phone_number`) |
| `PUT /costumers/:id` | JWT | altera `address` e `phone_number` |
| `DELETE /costumers/:id` | JWT | remove cliente |
| `GET /doc` | — | documentação Swagger |

O token vai no cabeçalho `x-access-token`. Na inicialização, o `npm start` roda `knex migrate:latest` e `knex seed:run` antes de subir o servidor (ver pendências: o seed apaga os dados).

---

## 2. Arquitetura (o que está implantado)

Módulos implantados pelo [deploy.sh](deploy.sh): `gcp_create_network`, `gcp_create_database`, `gcp_create_cloudrun_app` e `gcp_create_deploy_static` (front-end).
O módulo `gcp_create_instance` (VM) fica no repositório, mas **não será implantado** e não faz parte da arquitetura.

```mermaid
flowchart LR
    user(["Usuário interno<br/>(navegador ou cliente HTTP)"])
    dba(["DBA — IP autorizado /32"])
    hub["Docker Hub<br/>felipesergios/simple-api:latest"]

    subgraph gcp["Projeto GCP felipeufrn — southamerica-east1"]
        site["Cloud Storage: site estático<br/>login e cadastro de clientes<br/>(extensão)"]
        run["Cloud Run v2: nodejs-web<br/>conta de serviço: nodejs-cloudrun<br/>0 a 3 instâncias, 1 vCPU / 1 GiB"]
        sm["Secret Manager<br/>mysql-sandbox-root<br/>(criado fora do Terraform)"]

        subgraph vpc["VPC gcp-mycloud-network"]
            infra["subnet infra 172.16.10.0/24"]
            prod["subnet prod 172.16.20.0/24"]
            nat["Cloud Router + Cloud NAT<br/>(sem uso)"]
        end

        psa["Private Services Access<br/>10.200.0.0/16 (peering)"]
        sql[("Cloud SQL MySQL 8.4<br/>db-f1-micro, zonal<br/>banco my-database<br/>DADOS PESSOAIS")]
        state[("Cloud Storage<br/>felipeufrn-terraform-state<br/>(criado fora do Terraform)")]
    end

    user -->|"HTTPS: baixa a página"| site
    user -->|"HTTPS + JWT (fetch, CORS)"| run
    hub -.->|"pull da imagem no deploy"| run
    run -->|"lê senha (secretAccessor)"| sm
    run -->|"Direct VPC egress, TCP 3306"| infra
    infra --> psa --> sql
    dba -->|"TCP 3306 via IP público"| sql
```

### Componentes

| Componente | Módulo | Modelo de serviço | Por que | Alternativa descartada |
|---|---|---|---|---|
| Cloud Run `nodejs-web` | `gcp_create_cloudrun_app` | PaaS (serverless de contêiner) | escala a zero, sem SO para manter, cobra por uso | VM e2-micro (cobra 24 h e exige manutenção), GKE (custo de cluster e balanceador) |
| Cloud SQL MySQL 8.4 | `gcp_create_database` | PaaS (DBaaS) | a aplicação usa Knex + mysql2 e tabelas relacionais; backup e patch gerenciados | Firestore (exigiria reescrever a camada de dados), MySQL em VM (sem gerenciamento) |
| Secret Manager | (fora do Terraform) | SaaS | senha fora do Git e do código | senha no `terraform.tfvars` |
| VPC, subnets, PSA | `gcp_create_network` | IaaS (rede) | acesso ao banco só por IP privado | Cloud SQL só com IP público |
| Cloud NAT | `gcp_create_network` | IaaS (rede) | criado junto com a rede para dar saída à Internet a VMs sem IP público | sem uso, porque a VM não será implantada (ver pendências) |
| Bucket de estado | (fora do Terraform) | armazenamento de objetos | estado compartilhado com lock entre integrantes | estado local (conflitos entre integrantes) |
| Site estático (extensão) | `gcp_create_deploy_static` | armazenamento de objetos | custo ocioso quase zero; interface publicada sem mexer na API | servir o HTML pelo próprio Express |

---

## 3. Como implantar

Pré-requisitos: `terraform >= 1.6`, `gcloud` autenticado (`gcloud auth application-default login`), acesso ao projeto.

1. Criar uma vez os recursos que o Terraform não cria (ver seção 8):
   ```bash
   gcloud storage buckets create gs://felipeufrn-terraform-state --location=southamerica-east1 --uniform-bucket-level-access
   printf '%s' 'SENHA-FORTE' | gcloud secrets create mysql-sandbox-root --data-file=- --replication-policy=user-managed --locations=southamerica-east1
   ```
2. Em cada módulo habilitado: `cp terraform.tfvars.example terraform.tfvars` e preencher.
3. Na raiz: `./deploy.sh` (ordem: rede → banco → Cloud Run).
4. No fim, o `deploy.sh` gera `site/js/config.js` com a URL da API, envia o site ao bucket e mostra os dois endereços: front-end (output `app_url`) e API (output `simple_api__url`). Para publicar o site é preciso ter o `gcloud` instalado. Teste da API:
   ```bash
   curl -s -X POST "$URL/login" -H 'Content-Type: application/json' -d '{"user":"USUARIO","password":"SENHA"}'
   ```

---

## 4. SLO

| | Valor |
|---|---|
| SLI | proporção de requisições à API respondidas sem 5xx, pela métrica `run.googleapis.com/request_count` agrupada por `response_code_class` |
| SLO | **99%** das requisições sem 5xx em janela móvel de 30 dias (orçamento de erro equivalente a ≈ 7 h 12 min de indisponibilidade total) |
| Alerta | política no Cloud Monitoring: taxa de 5xx acima de 5% por 5 minutos |
| Medido | registrado no `CHECKPOINT.md` (Aula 29) |

Por que 99% e não mais: o Cloud SQL é **zonal** e `db-f1-micro` (núcleo compartilhado) não tem cobertura do SLA do Cloud SQL. Prometer mais que a dependência entrega seria incoerente.

O que acontece quando o banco cai: `GET /` com token continua `200` porque não consulta o banco (health check raso), enquanto `/costumers` e `/login` falham. Se uma instância nova partir com o banco fora, o `npm start` falha na migração e o contêiner nem sobe. A detecção precisa vir do alerta de 5xx, não de `GET /`.

---

## 5. Segurança e IAM

| Identidade | Papel | Escopo | Justificativa |
|---|---|---|---|
| `nodejs-cloudrun` (conta dedicada do Cloud Run) | `roles/secretmanager.secretAccessor` | **só** o segredo `mysql-sandbox-root` | ler a senha do banco; nenhum papel no projeto |
| `allUsers` | `roles/run.invoker` | serviço `nodejs-web` | a API precisa ser acessada pelo navegador; a autorização é feita pela aplicação com JWT |
| Integrantes da equipe | `roles/editor` / `roles/owner` | projeto | administração da infraestrutura (pessoas, nunca a aplicação) |

**Se a credencial da aplicação vazar:** a conta `nodejs-cloudrun` só lê a senha do MySQL. Com ela, de dentro da VPC ou do IP autorizado do DBA, o atacante lê e altera todos os clientes, porque o usuário do banco é `root`. Não consegue criar recursos nem ler outros segredos.

**Quem pode alterar dados hoje:** qualquer usuário autenticado lê, altera e apaga qualquer cliente. Não há papéis (administrador × atendente).

---

## 6. Dados pessoais (LGPD)

| Dado | Onde fica | Região | Finalidade | Base legal (Lei 13.709/2018) | Retenção | Quem acessa |
|---|---|---|---|---|---|---|
| Nome completo, endereço, data de nascimento, telefone do cliente | Cloud SQL, tabela `costumers` | southamerica-east1 | cadastro e contato com clientes | execução de contrato (art. 7º, V) | enquanto durar a relação com o cliente + 5 anos (prazo prescricional do CDC, art. 27) — sem rotina automática hoje | qualquer usuário autenticado |
| E-mail de login e hash bcrypt da senha | Cloud SQL, tabela `users` | southamerica-east1 | autenticação | execução de contrato (art. 7º, V) | enquanto o usuário estiver ativo | conta `root` do banco |
| IP e user-agent das requisições | Cloud Logging (`_Default`) | `global` (padrão do bucket de logs) | diagnóstico e segurança | legítimo interesse (art. 7º, IX) | 30 dias | integrantes do projeto |

- **Minimização:** a API só grava os quatro campos do cliente; não há CPF. Mas `GET /costumers` devolve todos os clientes com todos os campos, sem paginação nem filtro por perfil.
- **Região:** os dados do banco ficam no Brasil. Os logs ficam no bucket `_Default` com localização `global`, o que pode ser transferência internacional (art. 33). Mitigação: criar bucket de logs em `southamerica-east1`.
- **Dados do projeto:** só dados **fictícios** (seed) são usados na disciplina.

---

## 7. Custos

Valores aproximados para `southamerica-east1`; conferir na [calculadora do Google Cloud](https://cloud.google.com/products/calculator).

| Componente | Cobra ocioso? | Estimativa mensal (730 h) | Base |
|---|---|---|---|
| Cloud SQL `db-f1-micro` | **sim** | ≈ US$ 12 | instância de núcleo compartilhado em São Paulo |
| Disco do Cloud SQL (10 GB SSD, padrão) | **sim** | ≈ US$ 2 a 3 | armazenamento SSD |
| Cloud NAT | não (nenhuma VM o usa) | ≈ US$ 0 | US$ 0,0014 por VM-hora + US$ 0,005/h por IP + US$ 0,045/GiB |
| Cloud Run (0 a 3 instâncias) | não | ≈ US$ 0 (dentro do free tier: 180 mil vCPU-s, 360 mil GiB-s, 2 milhões de requisições) | cobrança por requisição |
| Secret Manager | quase zero | < US$ 0,10 | 1 segredo |
| Cloud Storage (estado do Terraform + site) | quase zero | < US$ 0,10 | poucos MB |
| **Total ligado 24 h** | | **≈ US$ 15/mês** | dominado pelo Cloud SQL |

- O Cloud SQL é ~95% do custo e cobra mesmo sem nenhuma requisição. Por isso o `./destroy.sh` roda ao fim de cada sessão de trabalho e o `./deploy.sh` ao recomeçar.
- Com orçamento de US$ 20, deixar tudo ligado direto até a Aula 30 caberia, mas sem margem para erros.
- Custo real medido: ver `CHECKPOINT.md`, etapa de custos.

---

## 8. Roteiro de desligamento

1. `./destroy.sh` — destrói site → Cloud Run → banco → rede e grava `destroy.log`.
2. Apagar o que foi criado fora do Terraform:
   ```bash
   gcloud secrets delete mysql-sandbox-root --project=felipeufrn
   gcloud storage rm -r gs://felipeufrn-terraform-state
   ```
3. Inventário final (deve sair vazio, exceto recursos padrão do Google):
   ```bash
   gcloud asset search-all-resources --scope=projects/felipeufrn \
     --format="table(assetType,name.basename(),location)" > inventario-final.txt
   ```
4. Commitar `destroy.log` (está no `.gitignore`: `git add -f destroy.log`) e `inventario-final.txt`.

---

## 9. Pendências conhecidas (por prioridade)

**Críticas — segurança e dados**
- [ ] A imagem pública `felipesergios/simple-api` contém `.env`, `.git` e o arquivo `api-deploy.yml` com o segredo JWT e uma senha de banco em texto puro. Trocar esses segredos, criar `.dockerignore` (`.env`, `.git`, `api-deploy.yml`, `node_modules`) e reconstruir a imagem.
- [ ] O `npm start` roda `knex seed:run` a cada partida, e o seed **apaga todos os clientes e usuários**. Com o Cloud Run escalando a zero, cada partida a frio zera o banco. Tirar o seed do `start` e rodar migração uma vez (Cloud Run Job ou manualmente).
- [ ] O seed cria usuários administradores com senhas fixas que estão no código público (e um deles com senha sem hash). Remover e criar usuários reais fora do código.

**Importantes**
- [ ] Trocar `root@%` por usuário dedicado da aplicação, só com permissão no banco `my-database`.
- [ ] Mover a variável `SECRET` (chave do JWT) para o Secret Manager.
- [ ] Avaliar remover o IP público do Cloud SQL.
- [ ] Imagem no Artifact Registry com tag do commit, em vez de `docker.io/...:latest`.
- [ ] Bucket de logs em `southamerica-east1`.
- [ ] Restringir o CORS da API (hoje `cors()` aceita qualquer origem). Exige mudar o código da API. Observação: páginas servidas por `storage.googleapis.com` compartilham a mesma origem com todos os buckets do Google; uma restrição de fato exige domínio próprio ou Firebase Hosting.

**Organização do projeto**
- [ ] Confirmação do professor, por escrito, para o tema próprio.
- [ ] Projeto dedicado com `-a3` no ID e orçamento de US$ 20 com alertas em 50/90/100%.
- [ ] Repositório no **GitLab** com acesso do professor.
- [ ] Remover sobras do Zabbix (`zabbix_server_host`, tag `cloud-run-zabbix`, comentário `ZABBIX WEB`).
- [ ] Decidir se o Cloud NAT continua (nenhum recurso implantado o usa).
- [ ] Ativar backups automáticos do Cloud SQL (`backup_configuration`), hoje desligados.

## Documentos

- [ONE-PAGER.md](ONE-PAGER.md) — hipótese inicial e responsabilidades
- [ACOMPANHAMENTO.md](ACOMPANHAMENTO.md) — registro por aula
- `CHECKPOINT.md` — evidências da Aula 29, gerado com os comandos de [docs/checkpoint-comandos.md](docs/checkpoint-comandos.md)
