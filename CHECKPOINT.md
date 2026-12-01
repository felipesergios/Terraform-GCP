# CHECKPOINT — 01/12/2026

Projeto: `imd0419-walteraraujo` (conta de Walter Araújo, créditos IMD0419) — Região: `southamerica-east1`
API: https://nodejs-web-kayyggsfsa-rj.a.run.app
Front-end: https://storage.googleapis.com/imd0419-walteraraujo-static-site/index.html

Ambiente criado com `./deploy.sh` no Cloud Shell em 01/12/2026 (conclusão às 16:34 UTC). Comandos usados: [docs/checkpoint-comandos.md](docs/checkpoint-comandos.md).
Horários em UTC (Brasília = UTC-3). O e-mail da conta pessoal foi omitido.

## Resumo

| Verificação | Resultado | Situação |
|---|---|---|
| Inventário × diagrama | Todas as caixas do diagrama existem. Fora do diagrama: rede `default` e conta de serviço padrão do Compute, criadas automaticamente com o projeto | Atenção |
| IAM | Owner só para pessoa; `nodejs-cloudrun` só com `secretAccessor` no segredo; nenhuma chave `.json` | OK, com 1 ressalva |
| Firewall | Nenhuma regra na `gcp-mycloud-network`. A rede `default` tem SSH, RDP e ICMP abertos a `0.0.0.0/0` (sem VMs) | Atenção |
| Cloud SQL | IP privado + IP público restrito a 1 IP /32; SSL não obrigatório | Atenção |
| Localização (LGPD) | Tudo em `southamerica-east1`; segredo com replicação automática | OK |
| Custos | Estimado pelo tempo de uso: menos de US$ 0,05 no teste (faturamento real com 1 dia de atraso) | Estimado |
| Caos (Cloud SQL parado) | API inteira indisponível por 24 min 25 s; volta cerca de 1 min após o `apply` | Feito |
| Drift | Diferença no banco durante o caos (`apply`: 1 changed); exit 0 em todos após restaurar | Feito |

## 1. Arquitetura — inventário

| Recurso | Nome | Local | No diagrama? |
|---|---|---|---|
| Cloud Run | `nodejs-web` | southamerica-east1 | Sim |
| Cloud SQL MySQL 8.4, db-f1-micro | `my-database-instance` (IP privado 10.200.0.3, público 35.247.251.135) | southamerica-east1-c | Sim |
| VPC | `gcp-mycloud-network` (sub-redes `infra` 172.16.10.0/24 e `prod` 172.16.20.0/24) | southamerica-east1 | Sim |
| Cloud Router (NAT) | `gcp-mycloud-router` | southamerica-east1 | Sim (sem uso) |
| Bucket | `imd0419-walteraraujo-static-site` (front-end) | SOUTHAMERICA-EAST1 | Sim |
| Bucket | `imd0419-walteraraujo-tfstate` (estado do Terraform) | SOUTHAMERICA-EAST1 | Sim |
| Secret Manager | `mysql-sandbox-root` | replicação automática | Sim |
| Conta de serviço | `nodejs-cloudrun` | — | Sim |
| VMs | nenhuma | — | — |
| VPC | `default` (modo automático) | — | **Não**: criada com o projeto |
| Conta de serviço | Compute Engine default | — | **Não**: criada com o projeto |

Ação: excluir a rede `default` (não é usada) para zerar a lista de recursos fora do diagrama.

## 2. Segurança e IAM

Política do projeto (sem os agentes de serviço do Google):

| Papel | Membro |
|---|---|
| `roles/owner` | user: Walter Araújo (conta institucional) |
| `roles/editor` | serviceAccount: Compute Engine default (`97109711235-compute@developer.gserviceaccount.com`) |

- Chaves de conta de serviço gerenciadas pelo usuário: **nenhuma** nas duas contas.
- Segredo `mysql-sandbox-root`: só `nodejs-cloudrun` com `roles/secretmanager.secretAccessor`.
- Cloud Run `nodejs-web`: `allUsers` com `roles/run.invoker`. É intencional, porque a API é pública e a autenticação é feita na aplicação (JWT).
- Ressalva: a conta padrão do Compute tem `roles/editor`, que é o padrão do Google. Não é usada pelo projeto; o recomendado é remover o papel.

Firewall com origem `0.0.0.0/0`:

| Regra | Rede | Permite |
|---|---|---|
| `default-allow-icmp` | default | icmp |
| `default-allow-rdp` | default | tcp:3389 |
| `default-allow-ssh` | default | tcp:22 |

Todas estão na rede `default`, que não tem VMs. A `gcp-mycloud-network` não tem nenhuma regra de entrada.

Rede do Cloud SQL:

```yaml
authorizedNetworks:
- name: dba-access
  value: <IP do administrador>/32   # omitido
ipv4Enabled: true
privateNetwork: projects/imd0419-walteraraujo/global/networks/gcp-mycloud-network
requireSsl: false
sslMode: ALLOW_UNENCRYPTED_AND_ENCRYPTED
```

Ressalva: o IP público aceita conexão sem criptografia vinda do IP autorizado. Recomendado: `sslMode: ENCRYPTED_ONLY` ou desligar o IP público.

## 3. Custos

Valor real indisponível: o faturamento é consolidado com até 1 dia de atraso, e o projeto não tem export para o BigQuery.

Estimativa pelo tempo de uso em 01/12/2026: ambiente no ar por cerca de 1 h 45 min, com o Cloud SQL ligado por cerca de 1 h 20 min (ficou parado durante o caos). A cerca de US$ 0,02/h para o db-f1-micro, o teste custou **menos de US$ 0,05**, quase tudo do Cloud SQL. Crédito disponível no início: US$ 49,99 de US$ 50,00.

## 4. LGPD — localização dos recursos

| Recurso | Local |
|---|---|
| Cloud SQL (dados pessoais dos clientes) | southamerica-east1-c |
| Cloud Run | southamerica-east1 |
| Buckets | SOUTHAMERICA-EAST1 |
| Segredo | replicação automática (várias regiões) |

Os dados pessoais ficam no Brasil. O segredo replicado é a senha do banco, não um dado pessoal.

## 5. Disponibilidade — teste de caos

Falha provocada: `gcloud sql instances patch my-database-instance --activation-policy=NEVER`.
Medidor a cada 5 s: `raso` = `GET /` com token (não consulta o banco); `banco` = `GET /costumers` com token. Log completo: [docs/evidencias/caos-2026-12-01.log](docs/evidencias/caos-2026-12-01.log).

| Horário (UTC) | raso | banco | Evento |
|---|---|---|---|
| 17:04:21 – 17:05:12 | 200 | 200 | Normal |
| 17:05:19 | 200 | 503 | Primeira falha (banco desligando) |
| 17:05:33 | 503 | 503 | A API inteira cai, inclusive a rota que não usa o banco |
| 17:05:53 – 17:29:31 | 500 / 000 | 500 / 000 | Indisponível; 000 = sem resposta em 10 s |
| antes de 17:28:31 | — | — | `terraform apply` no módulo do banco: 1 changed |
| 17:29:38 | 500 | 200 | Banco de volta; API subindo |
| 17:29:44 | 200 | 200 | Recuperado |

- Usuário vê: erro 500/503 ou tempo esgotado em **todas** as rotas, inclusive sem token. A página de erro é do Cloud Run, e não da aplicação: nenhuma instância da API fica de pé.
- Tempo até a falha aparecer: 7 s para a listagem, 21 s para a API inteira (a partir da última resposta 200).
- Alerta: nenhum disparou, porque não há política de alerta configurada.
- Indisponibilidade total: **24 min 25 s** (17:05:19 → 17:29:44). A maior parte é o intervalo até a restauração, feita manualmente.
- Verificações: 259, das quais 195 falharam.
- Causa provável: o `npm start` da imagem executa `migrate` e `seed`, que dependem do banco; sem banco, cada nova instância falha ao iniciar.

## 6. Drift após o caos

`gcp_create_database`: o Terraform detectou a diferença (a `activation_policy` estava `NEVER`; o código define `ALWAYS`), e o `terraform apply` restaurou: `Resources: 0 added, 1 changed, 0 destroyed`.

## 7. Drift após restaurar

```
17:28:31
gcp_create_network: exit 0
gcp_create_database: exit 0
gcp_create_cloudrun_app: exit 1   <- erro passageiro: a API ainda estava reiniciando
gcp_create_deploy_static: exit 0

17:30:50
gcp_create_network: exit 0
gcp_create_database: exit 0
gcp_create_cloudrun_app: exit 0
gcp_create_deploy_static: exit 0
```
