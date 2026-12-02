-- Novo Instrumento 2026 — curso: dimensão 4 de Engenharia, Produção e Construção (objetos 4.1–4.8 apresentados
-- pelo Inep/DAES em 25/11/2026). Gerada a partir de dimensao4('engenharia') em source-overrides/client/src/lib/novo-instrumento.ts.
-- Aditiva: acrescenta a variante "engenharia" aos objetos 4.1–4.7 do catálogo de curso (inativo) e cria o 4.8,
-- exclusivo desse perfil. Não altera as variantes de Direito e de Negócios nem as equivalências 2017→2026.
DO $eng$
DECLARE cat record;
BEGIN
 CREATE TEMP TABLE eng_obj(code text, label text, variant jsonb) ON COMMIT DROP;
 INSERT INTO eng_obj VALUES
  ('4.1','Laboratórios específicos para o desenvolvimento do perfil e competências esperadas do egresso','{"title":"Laboratórios específicos para o desenvolvimento do perfil e competências esperadas do egresso","hint":"Adequação e articulação com o PPC, as DCNs e o perfil do egresso; atividades planejadas e implementadas; infraestrutura, equipamentos, segurança, acessibilidade e manutenção; suporte técnico e gestão de resíduos; avaliação de uso por estudantes e docentes; uso dos resultados para melhoria, pesquisa e inovação.","temas":["acessibilidade","sustentabilidade"],"provisorio":true}'::jsonb),
  ('4.2','Espaços, recursos e ferramentas para o desenvolvimento de projetos','{"title":"Espaços, recursos e ferramentas para o desenvolvimento de projetos","hint":"Recursos pedagógicos que estimulam criação e inovação; espaços físicos e virtuais para simulação e experimentação; ferramentas e softwares especializados; suporte técnico e orientação; integração com ensino, pesquisa, extensão e setor produtivo.","temas":["interdisciplinaridade","ia"],"provisorio":true}'::jsonb),
  ('4.3','Formação com foco em sustentabilidade','{"title":"Formação com foco em sustentabilidade","hint":"Sustentabilidade no PPC e nas atividades curriculares; articulação com os ODS; competências para práticas sustentáveis; projetos, pesquisas e extensão ligados à sustentabilidade; ambiente institucional favorável.","temas":["sustentabilidade"],"provisorio":true}'::jsonb),
  ('4.4','Conexões do curso com organizações da sociedade relacionadas ao ecossistema da área','{"title":"Conexões do curso com organizações da sociedade relacionadas ao ecossistema da área","hint":"Parcerias e convênios com empresas, instituições e organizações do setor; participação de profissionais externos; projetos conjuntos; inserção dos estudantes em redes profissionais; contribuição para a formação e atualização do curso.","temas":["interdisciplinaridade","sustentabilidade"],"provisorio":true}'::jsonb),
  ('4.5','Estágio curricular obrigatório','{"title":"Estágio curricular obrigatório","hint":"Planejamento, regulamentação e acompanhamento; articulação com o perfil do egresso e as DCNs; campos de estágio adequados e supervisionados; experiência prática relevante; avaliação dos resultados e contribuições ao estudante.","temas":["inclusao"],"provisorio":true}'::jsonb),
  ('4.6','Trabalho de Conclusão de Curso','{"title":"Trabalho de Conclusão de Curso","hint":"Regulamentação e diretrizes claras; temas alinhados ao perfil do egresso e às demandas da área; orientação qualificada; competências de pesquisa, inovação e solução de problemas; avaliação com critérios definidos e transparentes.","temas":["interdisciplinaridade"],"provisorio":true}'::jsonb),
  ('4.7','Programas e estudos para a inserção no ambiente profissional dos estudantes','{"title":"Programas e estudos para a inserção no ambiente profissional dos estudantes","hint":"Orientação profissional e de carreira; programas de estágio, trainee e primeiro emprego; estudos e acompanhamento da inserção dos egressos; articulação com o setor produtivo e entidades da área; uso das informações para aprimorar o curso.","temas":["autoavaliacao"],"provisorio":true}'::jsonb),
  ('4.8','Relevância e estado atual da tecnologia nos cursos','{"title":"Relevância e estado atual da tecnologia nos cursos","hint":"Atualização curricular frente aos avanços tecnológicos; equipamentos, ferramentas e softwares atuais; tecnologias emergentes no ensino, pesquisa e extensão; capacitação docente; monitoramento contínuo das tendências da área.","temas":["ia"],"provisorio":true}'::jsonb);
 FOR cat IN SELECT id FROM public.vertice_instrument_catalog WHERE instrument_code='novo_instrumento_2026_curso' AND instrument_version='2026-proposta' LOOP
  UPDATE public.vertice_instrument_objects o SET reference = jsonb_set(
      jsonb_set(o.reference, '{variants}', coalesce(o.reference->'variants','{}'::jsonb) || jsonb_build_object('engenharia', e.variant)),
      '{applicability}', to_jsonb('Cursos da Área 04 (Direito, Negócios e Administração) e de Engenharia, Produção e Construção, conforme o perfil do curso.'::text))
   FROM eng_obj e WHERE o.catalog_id=cat.id AND o.object_code=e.code;
  INSERT INTO public.vertice_instrument_objects(catalog_id,object_code,dimension,object_label,description,reference)
   SELECT cat.id,e.code,'4',e.label,NULL,
     jsonb_build_object('group','Engenharia, Produção e Construção','hint',e.variant->>'hint','temas',e.variant->'temas','provisorio',true,
       'applicability','Somente cursos de Engenharia, Produção e Construção.','variants',jsonb_build_object('engenharia',e.variant))
   FROM eng_obj e WHERE e.code='4.8'
   ON CONFLICT (catalog_id,object_code) DO NOTHING;
  UPDATE public.vertice_instrument_catalog SET source_provenance = source_provenance || '{"engenharia_added_at":"2026-12-02","engenharia_source":"Apresentação Inep/DAES — UFMG em Diálogo, 25/11/2026 (proposta, ainda não publicada em portaria)"}'::jsonb WHERE id=cat.id;
 END LOOP;
END $eng$;
