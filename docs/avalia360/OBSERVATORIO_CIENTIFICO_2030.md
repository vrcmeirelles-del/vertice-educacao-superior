# Observatório Científico Vértice 2030
## Objetivo e estágio
Módulo nativo da Vértice, vinculado ao Avalia 360° e ao Sapiens 360°. A V1 é um catálogo auditável de evidências e decisões institucionais; o candidato SQL está em `supabase/migrations_nao_aplicadas/`. Não há migração ou publicação em produção neste marco, nem referências bibliográficas sem conferência.
## Fluxo
Radar Científico semanal → registro humano dos metadados e da análise → revisão independente por coordenação/gestão → contexto homologado no Sapiens. A homologação não significa validação empírica local e não altera algoritmos, notas, riscos ou intervenções automaticamente.
- Fonte HTTPS e DOI quando conhecido, data de publicação e verificação, acesso ao texto (resumo/parcial/integral), metodologia, resultados, limitações, aplicação proposta.
- Estados pendente, homologada, não homologada; decisão motivada; autor não homologa a própria referência; estados finais não são sobrescritos. Duplicação de URL/DOI bloqueada por curso.
- Escopo institucional + curso pela autorização do Avalia 360° (AAL2); tabelas sem acesso direto e trilha de auditoria; Sapiens consulta somente homologadas nos cursos autorizados. Sem PII discente. Não inserir dados de participantes em campos livres.
## Linhas de pesquisa
Rubricas e competências práticas; concordância entre avaliadores; trajetórias por competência; validação psicométrica; precisão e incerteza; estabilidade e invariância de escalas. Seleção em PubMed, PMC, periódicos científicos e relatórios técnicos auditáveis; não inventar DOI, autores, resultados ou força de evidência.
## Etapa científica subsequente (não implementada nesta entrega)
Reaproveitar os contratos e motores determinísticos do Avalia (`agreement.ts`, `fairness.ts`, `competency-mastery.ts`, `longitudinal-engine.ts`). Definir e homologar protocolo, versionamento de rubricas e categorias, estações práticas, perfis de avaliadores e observações, autoavaliação, calibrações, trajetórias, incerteza de medida e execuções de validação psicométrica. Não duplicar entidades canônicas; diferenciar precisão de confiabilidade e validade. Indicadores exigem amostra suficiente, incerteza e protocolo versionado, sem IA nem decisão automática.
## Piloto proposto
Direito UNITOP 2027/1, sujeito à aprovação institucional. Selecionar competências, elaborar rubricas ancoradas, treinar corretores, pactuar amostra e análise de concordância, registrar perdas e vieses, comparar medidas apenas quando comparáveis, comunicar resultados agregados. Antes de expandir: validação do NDE, decisão metodológica documentada e critérios de governança.
## Implantação
Revisar PR, executar contratos SQL em banco descartável e testes cliente, homologar escopo de permissão e comportamento de navegação. Somente após aprovação aplicar a migração no Supabase existente, reconciliar seu nome/versão com o registro de produção conforme MIGRACOES.md, publicar o serviço canônico e conferir a rota autenticada. A ingestão automática do radar requer conector e autorização explícitos; não há importação agendada na V1.

## V2 — operacionalização PD&I (candidato)
Projetos vinculados à evidência homologada, maturidade 3–7, cronologia imutável por etapa, protocolo, critérios de sucesso, ética, prazo, referências GitHub e validação independente; Sapiens consulta projetos validados/incorporados. A etapa 7 é registro de decisão humana, não verificação automática de merge. A V2 amplia as linhas de investigação e módulos de aplicação, sem modificar algoritmos. Veja [regimento e agenda](REGIMENTO_OBSERVATORIO_2030.md) e [contrato do Radar](RADAR_CIENTIFICO_CONTRATO.md). Integração direta ao Planejamento Estratégico e importação agendada permanecem futuras.
