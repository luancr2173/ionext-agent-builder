-- "Áudio e imagem" passa a ser vendido no app: o Builder já transcreve áudio e lê fotos.
-- Uma função do app pode ligar mais de uma capacidade do Builder.
alter table public.app_features rename column capability to capabilities;
alter table public.app_features alter column capabilities type text[] using case when capabilities is null then '{}'::text[] else array[capabilities] end;
alter table public.app_features alter column capabilities set default '{}', alter column capabilities set not null;

update public.app_features
   set capabilities = array['audio_transcription', 'image_understanding'], disponivel = true
 where slug = 'audio_imagem';
