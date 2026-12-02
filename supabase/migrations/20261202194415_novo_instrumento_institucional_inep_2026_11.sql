-- Novo Instrumento 2026 — avaliação institucional externa: estrutura apresentada pelo Inep/DAES em 25/11/2026
-- (UFMG em Diálogo). Gerada a partir de source-overrides/client/src/lib/novo-instrumento.ts (OBJETOS_INSTITUCIONAL).
-- 1) Atualiza o catálogo institucional (inativo) de cada IES que o possui: eixos, títulos e roteiros; remove só
--    os códigos que deixaram de existir e que não têm referência.
-- 2) Vínculos de documentos (vertice_instrumento_correspondencias) com códigos antigos: cria o vínculo no código
--    novo (mapa CODIGOS_INSTITUCIONAL_ANTERIOR) e marca o antigo como descartado (vínculos são imutáveis).
DO $ni$
DECLARE cat record;
BEGIN
 CREATE TEMP TABLE ni_obj(code text, dim text, label text, ref jsonb) ON COMMIT DROP;
 INSERT INTO ni_obj VALUES
  ('E1.1','1','Missão, PDI e planejamento estratégico','{"hint":"PDI vigente, coerente com a missão; planejamento estratégico e orçamentário articulado ao PPI e ao plano de ação.","temas":["autoavaliacao","sustentabilidade"],"provisorio":true}'::jsonb),
  ('E1.2','1','Políticas para o ensino (graduação)','{"hint":"PPI coerente com o PDI e as DCN; inovação pedagógica, metodologias ativas e integração ensino-pesquisa-extensão.","temas":["interdisciplinaridade","ia"],"provisorio":true}'::jsonb),
  ('E1.3','1','Pesquisa, inovação e extensão','{"hint":"Iniciação científica, grupos de pesquisa e inovação; curricularização, registro e impacto social da extensão.","temas":["interdisciplinaridade","sustentabilidade","inclusao"],"provisorio":true}'::jsonb),
  ('E1.4','1','Atendimento ao estudante','{"hint":"Apoio psicopedagógico, permanência e nivelamento; acompanhamento de egressos com indicadores de empregabilidade.","temas":["inclusao","autoavaliacao"],"provisorio":true}'::jsonb),
  ('E1.5','1','Internacionalização','{"hint":"Acordos, mobilidade, dupla diplomação e cooperação internacional.","temas":["interdisciplinaridade"],"provisorio":true}'::jsonb),
  ('E1.6','1','Comunicação com a sociedade','{"hint":"Canais de comunicação, ouvidoria, transparência das informações institucionais e prestação de contas.","temas":["acessibilidade"],"provisorio":true}'::jsonb),
  ('E2.1','2','Comissão Própria de Avaliação (CPA)','{"hint":"Constituição, composição, plano de trabalho, instrumentos e resultados.","temas":["autoavaliacao"],"provisorio":true}'::jsonb),
  ('E2.2','2','Autoavaliação institucional','{"hint":"Ciclos de autoavaliação e meta-avaliação, uso de indicadores (CC, CPC, IGC, Enade) e devolutivas.","temas":["autoavaliacao","ia"],"provisorio":true}'::jsonb),
  ('E2.3','2','Planejamento e ciclo avaliativo','{"hint":"Ciclo trienal (Enade, CPA e visita in loco) planejado, com cronograma, responsáveis e metas.","temas":["autoavaliacao"],"provisorio":true}'::jsonb),
  ('E2.4','2','Cultura de avaliação e melhoria contínua','{"hint":"Uso dos resultados nas decisões da gestão, plano de melhoria e acompanhamento das ações.","temas":["autoavaliacao"],"provisorio":true}'::jsonb),
  ('E3.1','3','Inclusão e diversidade','{"hint":"Políticas de inclusão, cotas, ações afirmativas e acessibilidade.","temas":["inclusao","acessibilidade"],"provisorio":true}'::jsonb),
  ('E3.2','3','Sustentabilidade ambiental','{"hint":"Política ambiental, práticas sustentáveis e integração curricular.","temas":["sustentabilidade"],"provisorio":true}'::jsonb),
  ('E3.3','3','Desenvolvimento econômico e impacto social','{"hint":"Contribuição ao desenvolvimento regional, parcerias territoriais, compromisso com os ODS e impacto social das ações.","temas":["sustentabilidade","inclusao"],"provisorio":true}'::jsonb),
  ('E3.4','3','Ética, transparência e cidadania','{"hint":"Código de ética e integridade, transparência ativa e formação cidadã.","temas":["inclusao"],"provisorio":true}'::jsonb),
  ('E4.1','4','Gestão de pessoas','{"hint":"Plano de carreira, formação continuada e avaliação de docentes e técnicos.","temas":["autoavaliacao"],"provisorio":true}'::jsonb),
  ('E4.2','4','Governança','{"hint":"Organograma, regimentos, colegiados e fluxos decisórios.","temas":["autoavaliacao"],"provisorio":true}'::jsonb),
  ('E4.3','4','Gestão acadêmica','{"hint":"Processos acadêmicos, secretaria, registros, calendário e sistemas de gestão acadêmica.","temas":["autoavaliacao"],"provisorio":true}'::jsonb),
  ('E4.4','4','Sustentabilidade econômico-financeira','{"hint":"Equilíbrio receita-despesa, reservas, investimento e projeção.","temas":["sustentabilidade"],"provisorio":true}'::jsonb),
  ('E4.5','4','Transformação digital','{"hint":"ERP, BI, integração de dados e automação de processos; LGPD e proteção de dados (encarregado/DPO, política de privacidade).","temas":["ia"],"provisorio":true}'::jsonb),
  ('E4.6','4','Gestão da qualidade','{"hint":"Indicadores de gestão, processos documentados, auditorias e certificações.","temas":["autoavaliacao"],"provisorio":true}'::jsonb),
  ('E5.1','5','Bibliotecas','{"hint":"Acervo físico e digital, bases de dados, acesso remoto e acessibilidade.","temas":["acessibilidade","ia"],"provisorio":true}'::jsonb),
  ('E5.2','5','Ambientes de aprendizagem','{"hint":"Salas e ambientes flexíveis; manutenção e adequação ao uso.","temas":["acessibilidade"],"provisorio":true}'::jsonb),
  ('E5.3','5','Laboratórios','{"hint":"Laboratórios com regulamento, equipamentos, segurança, manutenção e uso registrado.","temas":["acessibilidade","sustentabilidade"],"provisorio":true}'::jsonb),
  ('E5.4','5','Infraestrutura tecnológica','{"hint":"Rede, datacenter, nuvem, segurança e suporte técnico.","temas":["ia"],"provisorio":true}'::jsonb),
  ('E5.5','5','Acessibilidade','{"hint":"Design universal, rotas acessíveis, tecnologias assistivas e sinalização.","temas":["acessibilidade","inclusao"],"provisorio":true}'::jsonb),
  ('E5.6','5','Ambientes físicos e digitais','{"hint":"Espaços administrativos e de convivência, ambientes virtuais e polos EaD (quando aplicável, Decreto nº 12.456/2025).","temas":["acessibilidade"],"provisorio":true}'::jsonb);
 CREATE TEMP TABLE ni_map(old_code text, new_code text) ON COMMIT DROP;
 INSERT INTO ni_map VALUES
  ('E1.1','E1.1'),
  ('E1.2','E2.1'),
  ('E1.3','E2.2'),
  ('E1.4','E2.2'),
  ('E1.5','E1.1'),
  ('E2.1','E3.3'),
  ('E2.2','E3.1'),
  ('E2.3','E1.3'),
  ('E2.4','E3.2'),
  ('E3.1','E1.2'),
  ('E3.2','E1.2'),
  ('E3.3','E1.3'),
  ('E3.4','E1.3'),
  ('E3.5','E4.1'),
  ('E3.6','E1.4'),
  ('E3.7','E1.5'),
  ('E4.1','E4.2'),
  ('E4.2','E4.5'),
  ('E4.3','E4.5'),
  ('E4.4','E4.4'),
  ('E4.5','E1.6'),
  ('E5.1','E5.2'),
  ('E5.2','E5.1'),
  ('E5.3','E5.5'),
  ('E5.4','E5.4'),
  ('E5.5','E5.6');

 FOR cat IN SELECT id FROM public.vertice_instrument_catalog WHERE instrument_code='novo_instrumento_2026_institucional' AND instrument_version='2026-proposta' LOOP
  UPDATE public.vertice_instrument_catalog SET
    structure='{"dimension_kind":"eixo","dimensions":[{"code":1,"name":"Desenvolvimento Institucional e Políticas Acadêmicas"},{"code":2,"name":"Planejamento e Avaliação Institucional"},{"code":3,"name":"Responsabilidade Social"},{"code":4,"name":"Políticas de Gestão"},{"code":5,"name":"Infraestrutura"}],"status":"provisorio","scales":{"maturidade":[{"nivel":1,"sintese":"Presença limitada"},{"nivel":2,"sintese":"Atendimento inicial"},{"nivel":3,"sintese":"Implementação"},{"nivel":4,"sintese":"Integração"},{"nivel":5,"sintese":"Resultados e melhoria contínua"}],"impacto":["Requisitos básicos","Baixo impacto","Médio impacto","Alto impacto"]}}'::jsonb,
    source_provenance=source_provenance || '{"status":"provisorio","official_text_verified":false,"revised_at":"2026-12-02","revision_source":"Apresentação Inep/DAES — UFMG em Diálogo, 25/11/2026 (proposta, ainda não publicada em portaria)","note":"Eixos e temas conforme a apresentação do Inep/DAES de 25/11/2026; roteiros (hint) são do Vértice. Versão anterior baseada no parecer CONIF/FDE jul/2026."}'::jsonb
   WHERE id=cat.id;
  INSERT INTO public.vertice_instrument_objects(catalog_id,object_code,dimension,object_label,description,reference)
   SELECT cat.id,code,dim,label,NULL,ref FROM ni_obj
   ON CONFLICT (catalog_id,object_code) DO UPDATE SET dimension=excluded.dimension, object_label=excluded.object_label, reference=excluded.reference;
  DELETE FROM public.vertice_instrument_objects o WHERE o.catalog_id=cat.id AND NOT EXISTS (SELECT 1 FROM ni_obj n WHERE n.code=o.object_code)
   AND NOT EXISTS (SELECT 1 FROM public.vertice_instrument_equivalences e WHERE (e.source_catalog_id=cat.id AND e.source_code=o.object_code) OR (e.target_catalog_id=cat.id AND e.target_code=o.object_code));
  IF (SELECT count(*) FROM public.vertice_instrument_objects WHERE catalog_id=cat.id)<>26 THEN RAISE EXCEPTION 'catalogo institucional % incompleto', cat.id; END IF;
 END LOOP;

 -- Vínculos são imutáveis (trigger check_instrumento_correspondencia): cria o vínculo no código novo e
 -- descarta o antigo, preservando o histórico. Só os vínculos que existiam antes desta migração.
 CREATE TEMP TABLE ni_old ON COMMIT DROP AS
  SELECT c.id, m.new_code FROM public.vertice_instrumento_correspondencias c JOIN ni_map m ON m.old_code=c.target_object_code
  WHERE m.old_code<>m.new_code AND c.suggestion_status<>'descartado';
 INSERT INTO public.vertice_instrumento_correspondencias(institution_id,source_file_id,target_object_code,suggestion_status,confidence,method,rationale,
   source_instrument,source_instrument_version,target_instrument,target_instrument_version,compatibility,evidence_excerpts)
  SELECT c.institution_id,c.source_file_id,o.new_code,c.suggestion_status,c.confidence,c.method,
   left('Migrado de '||c.target_object_code||' para '||o.new_code||' (estrutura apresentada pelo Inep em 25/11/2026). '||c.rationale,1200),
   c.source_instrument,c.source_instrument_version,c.target_instrument,c.target_instrument_version,c.compatibility,c.evidence_excerpts
  FROM ni_old o JOIN public.vertice_instrumento_correspondencias c ON c.id=o.id
  ON CONFLICT (source_file_id,target_object_code) DO NOTHING;
 UPDATE public.vertice_instrumento_correspondencias c SET suggestion_status='descartado' FROM ni_old o WHERE c.id=o.id;
END $ni$;
