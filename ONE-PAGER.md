# One-pager — Projeto A3

**Equipe (Grupo 07):** Walter Araújo (20230046026) e Felipe Sérgio (20210063119)
**Disciplina:** IMD0419 — Computação em Nuvem — UFRN/IMD

## 1. Problema e público

Pequenas empresas mantêm o cadastro de clientes em planilhas espalhadas, sem controle de acesso e sem cópia segura. A Simple API oferece um cadastro de clientes centralizado, com login, para a equipe interna de atendimento e vendas.

## 2. Padrão de arquitetura

**B — API + banco gerenciado.** API Node.js em contêiner no Cloud Run, Cloud SQL MySQL com IP privado, senha no Secret Manager.

Característica do problema que levou ao padrão: os dados são **relacionais** (usuários e clientes em tabelas, acessados com Knex/MySQL) e a aplicação já existia sobre MySQL. Trocar para Firestore exigiria reescrever a camada de dados. O custo é a instância cobrada por hora, controlado com `destroy.sh` entre sessões.

### Mudança de tema (registro)

A equipe tentou implantar o código inicial da Reserva de Salas pelo `deploy.sh` no Cloud Shell. O build da imagem concluía, mas o envio ao Artifact Registry (`us-central1-docker.pkg.dev/<projeto>/a3/reservas`) falhava com `connect: connection refused` na porta 443, com as camadas paradas em `Waiting`. As permissões e a autenticação do usuário foram verificadas e o erro persistiu.
Linha do tempo:

| Data | Evento |
|---|---|
| 19/11/2026 | E-mail do Grupo 07 ao professor relatando a falha no envio da imagem, com o log em anexo. |
| 24/11/2026 | Primeira resposta do professor, sem solução para o erro. |
| 26/11/2026 | O professor informa que o `deploy.sh` funcionou no ambiente dele, atribui o erro à rede da máquina local (proxy, firewall, VPN ou rede da instituição) e sugere rodar o deploy pelo Cloud Shell. |

Observação: o erro original já tinha ocorrido **dentro do Cloud Shell**, por isso a sugestão não resolve o caso da equipe.

A aplicação escolhida cobre as mesmas dimensões da avaliação: dados pessoais (nome, endereço, data de nascimento, telefone), segurança (autenticação JWT), custo (banco cobrado por hora) e disponibilidade (dependência de um banco zonal).
Aceite do professor para o tema próprio: PREENCHER (ainda não houve aceite explícito).

## 3. Extensão

**Front-end separado:** página estática no Cloud Storage (módulo `gcp_create_deploy_static`) com login e cadastro de clientes, consumindo a API no Cloud Run via CORS.

## 4. Diagrama inicial

```mermaid
flowchart LR
    user(["Usuário interno"]) -->|HTTPS| site["Cloud Storage<br/>site estático (extensão)"]
    user -->|"fetch + CORS + JWT"| run["Cloud Run<br/>nodejs-web"]
    run -->|senha| sm["Secret Manager"]
    run -->|"IP privado, 3306"| sql[("Cloud SQL MySQL<br/>southamerica-east1")]
```

## 5. Créditos

| Integrante | Saldo de créditos (Aula 20) |
|---|---|
| Walter Araújo | US$ PREENCHER |
| Felipe Sérgio | US$ PREENCHER |

Projeto hospedado na conta de: Felipe Sérgio (projeto `felipeufrn`). Custo estimado com tudo ligado: ≈ US$ 15/mês (ver README, seção 7).

## 6. Matriz de responsabilidades até a Aula 30

| Tarefa | Responsável | Prazo |
|---|---|---|
| Corrigir imagem (seed, `.dockerignore`, segredos) | Felipe Sérgio | Aula 27 |
| Infraestrutura Terraform (rede, banco, Cloud Run) | Felipe Sérgio | Aula 27 |
| Extensão: front-end no Cloud Storage (deploy e teste) | Felipe Sérgio | Aula 28 |
| Segurança / IAM | Felipe Sérgio | Aula 28 |
| LGPD (mapa de dados pessoais, base legal, retenção) | Walter Araújo | Aula 28 |
| Custos, checkpoint e desligamento | Felipe Sérgio | Aula 29 |
| Relatório | Walter Araújo | Aula 30 |
| Slides e vídeo da demo | Walter Araújo | Aula 30 |
