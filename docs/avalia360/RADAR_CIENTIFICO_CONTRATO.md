# Contrato de entrada do Radar Científico
A rotina existente de sexta-feira é a origem das fichas. Para cada estudo, entregar um objeto JSON separado compatível com o formulário:
```json
{
  "title": "<título verificável>",
  "source_url": "<URL HTTPS original>",
  "doi": "",
  "publication_date": "",
  "checked_at": "AAAA-MM-DD",
  "topic": "rubricas",
  "access_level": "parcial",
  "methodology": "<desenho, amostra, método>",
  "findings": "<resultados sustentados pela fonte>",
  "limitations": "<limitações, vieses, incerteza>",
  "application": "<proposta de aplicação sem prometer eficácia>"
}
```
Campos entre sinais de menor/maior são placeholders, não dados reais. DOI/data de publicação podem ficar vazios se não verificados. Linhas: rubricas, concordancia, competencias, psicometria, incerteza, escalas, aprendizagem, permanencia, curriculo, egressos, qualidade, enade, gestao, ia, outros. Acesso: resumo, parcial, integral.
**Operação V2:** copiar o objeto do Radar, selecionar o curso em Avalia 360° → Observatório → Registrar evidência → Preencher a partir do Radar. Conferir e enviar. Não aceita status, autor, curso ou instituição do JSON; a revisão é humana. Importação em lote, execução diária automática e escrita agendada dependem de implementação/credenciais autorizadas; o workflow existente de sexta-feira não foi alterado neste PR.
