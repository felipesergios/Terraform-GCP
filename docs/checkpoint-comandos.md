# Comandos do checkpoint técnico (Aula 29)

Roteiro para gerar o `CHECKPOINT.md` na raiz do repositório, adaptado aos nomes deste projeto.
Rodar no Cloud Shell, com a conta do integrante dono do projeto e da conta de faturamento.
Cada bloco acrescenta uma seção ao arquivo (`tee -a`). Se uma etapa falhar, apague a seção dela no arquivo antes de refazer.

## 0. Variáveis

```bash
export PROJECT=felipeufrn            # trocar pelo projeto -a3, se for criado
export REGION=southamerica-east1
export SERVICE=nodejs-web
export SQL=my-database-instance
export SECRET=mysql-sandbox-root
gcloud config set project "$PROJECT"
```

## 1. Preparar

```bash
{ echo "# CHECKPOINT — $(date -Iseconds)"; echo
  echo "Projeto: $PROJECT — Região: $REGION"
  echo "URL: $(gcloud run services describe $SERVICE --region=$REGION --format='value(status.url)')"
} | tee CHECKPOINT.md
```

## 2. Arquitetura — inventário

Duas listas devem ficar vazias até a Aula 30: recursos da equipe fora do diagrama e caixas do diagrama que não existem.

```bash
{ echo; echo "## 1. Arquitetura — inventário"; echo '```'
  gcloud asset search-all-resources --scope=projects/$PROJECT \
    --format="table(assetType,name.basename(),location)"
  echo '```'
} | tee -a CHECKPOINT.md
```

Se `cloudasset` for negado, inventariar por serviço: `gcloud run services list`, `gcloud sql instances list`, `gcloud compute networks list`, `gcloud storage buckets list`, `gcloud secrets list`.

## 3. Segurança e IAM

Esperado: owner/editor só para pessoas; `nodejs-cloudrun` só com `secretAccessor` no segredo; nenhuma chave `.json`; nenhum firewall aberto a `0.0.0.0/0`.

```bash
{ echo; echo "## 2. Segurança e IAM"; echo '```'
  echo "### Política do projeto"
  gcloud projects get-iam-policy $PROJECT --flatten="bindings[].members" \
    --format="table(bindings.role,bindings.members)"
  echo; echo "### Chaves de conta de serviço gerenciadas pelo usuário"
  for sa in $(gcloud iam service-accounts list --format='value(email)'); do
    gcloud iam service-accounts keys list --iam-account="$sa" --managed-by=user
  done
  echo; echo "### Firewall aberto a 0.0.0.0/0"
  gcloud compute firewall-rules list --filter="sourceRanges:0.0.0.0/0"
  echo; echo "### IAM do segredo"
  gcloud secrets get-iam-policy $SECRET
  echo; echo "### IAM do Cloud Run"
  gcloud run services get-iam-policy $SERVICE --region=$REGION
  echo; echo "### Rede do Cloud SQL (IP público e redes autorizadas)"
  gcloud sql instances describe $SQL --format="yaml(settings.ipConfiguration)"
  echo '```'
} | tee -a CHECKPOINT.md
```

## 4. Custos (export de faturamento no BigQuery)

Trocar `PROJETO_LABS.DATASET.TABELA` pelo dataset ativado na Aula 23 (`bq ls` no projeto de labs). O valor que consome créditos é o **bruto**.

```bash
cat > /tmp/custo.sql <<SQL
SELECT service.description AS servico,
       ROUND(SUM(cost), 2) AS bruto,
       ROUND(SUM(cost) + SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0)), 2) AS liquido
FROM \`PROJETO_LABS.DATASET.TABELA\`
WHERE project.id = '$PROJECT'
  AND usage_start_time >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 30 DAY)
GROUP BY servico
ORDER BY bruto DESC
SQL
{ echo; echo "## 3. Custos — últimos 30 dias"; echo '```'
  bq query --use_legacy_sql=false < /tmp/custo.sql
  echo '```'
} | tee -a CHECKPOINT.md
```

Sem dataset: usar o Billing Reports filtrando pelo projeto e registrar a limitação.

## 5. Conformidade e LGPD — localização

Esperado: tudo em `southamerica-east1`. O segredo com replicação automática fica em várias regiões (é uma senha, não um dado pessoal, mas deve ser registrado).

```bash
{ echo; echo "## 4. LGPD — localização dos recursos"; echo '```'
  gcloud sql instances list --format="table(name,region,gceZone)"
  gcloud run services list
  gcloud storage buckets list --format="table(name,location)"
  gcloud secrets describe $SECRET --format="yaml(replication)"
  echo '```'
} | tee -a CHECKPOINT.md
```

## 6. Disponibilidade — teste de caos (padrão B: parar o Cloud SQL)

Em uma segunda aba, deixar o medidor rodando. `GET /` com token **não** consulta o banco (health check raso); `GET /costumers` consulta. Trocar `USUARIO` e `SENHA` por um usuário válido da tabela `users`.

```bash
URL=$(gcloud run services describe $SERVICE --region=$REGION --format='value(status.url)')
TOKEN=$(curl -s -X POST "$URL/login" -H 'Content-Type: application/json' \
  -d '{"user":"USUARIO","password":"SENHA"}' | sed -E 's/.*"token":"([^"]+)".*/\1/')
while true; do
  raso=$(curl -s -o /dev/null -w '%{http_code}' -H "x-access-token: $TOKEN" "$URL/")
  banco=$(curl -s -o /dev/null -w '%{http_code}' -H "x-access-token: $TOKEN" "$URL/costumers")
  echo "$(date +%T) raso=$raso banco=$banco"
  sleep 5
done
```

O token vale 1 hora. Esperado com o banco parado: `raso=200`, `banco=5xx` (ou a requisição fica pendurada até o timeout do pool do Knex).

Na primeira aba, provocar a falha e anotar o horário:

```bash
date +%T; gcloud sql instances patch $SQL --activation-policy=NEVER
```

Registrar no `CHECKPOINT.md`: horário da falha, o que o usuário viu (código HTTP), quanto tempo até aparecer, e se algum alerta disparou.
A restauração é feita pelo Terraform na etapa seguinte.

## 7. Reprodutibilidade — drift

Exit code: 0 sem diferenças, 1 erro, 2 drift. Esperado após o caos: 2 no módulo do banco.

```bash
check_drift() {
  for m in gcp_create_network gcp_create_database gcp_create_cloudrun_app; do
    ( cd "$m" && terraform init -input=false >/dev/null \
      && terraform plan -detailed-exitcode -input=false -var-file=terraform.tfvars -out=drift.tfplan >/dev/null
      echo "$m: exit $?"; rm -f drift.tfplan )
  done
}
{ echo; echo "## 6. Drift após o caos"; echo '```'; check_drift; echo '```'; } | tee -a CHECKPOINT.md
```

Restaurar e conferir:

```bash
( cd gcp_create_database && terraform apply -input=false -var-file=terraform.tfvars )
{ echo; echo "## 7. Drift após restaurar — $(date +%T)"; echo '```'; check_drift; echo '```'; } | tee -a CHECKPOINT.md
```

Tempo de recuperação = horário em que o medidor voltou a 200 − horário da falha.

## 8. Commit

```bash
git add CHECKPOINT.md && git commit -m "Checkpoint técnico da Aula 29" && git push
```
