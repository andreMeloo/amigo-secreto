-- =============================================================================
-- Fictional development data. NEVER put real family information here.
--
-- Attaches a demo event to the FIRST organizer account found in auth.users.
-- Create an organizer first (Supabase Dashboard → Authentication → Add user),
-- then run this script in the SQL Editor (optional — for testing only).
-- =============================================================================
do $$
declare
  v_owner uuid := (select id from auth.users order by created_at limit 1);
  v_event uuid;
  v_doce uuid;
  v_havaiana uuid;
  v_choc uuid;
  v_sweets uuid;
  v_size uuid;
  v_colors uuid;
  v_names text[] := array[
    'Ana Beatriz Rocha', 'Bruno Carvalho', 'Carla Menezes', 'Daniel Fontes',
    'Eduarda Lima', 'Felipe Andrade', 'Gabriela Torres', 'Henrique Batista'
  ];
  v_nicks text[] := array['Bia', null, 'Carlinha', 'Dani', 'Duda', null, 'Gabi', 'Rique'];
  v_sizes text[] := array['35/36', '41/42', '37/38', '43/44', '35/36', '39/40', '37/38', '41/42'];
  v_colors_list text[] := array['Rosa e branco', 'Preto', 'Azul', 'Verde', 'Lilás', 'Cinza', 'Amarelo', 'Azul-marinho'];
  v_choc_list text[] := array['Ao leite', 'Meio amargo', 'Branco', 'Ao leite com castanhas', 'Trufado', '70% cacau', 'Ao leite', 'Crocante'];
  v_ids uuid[] := '{}';
  v_pid uuid;
  i integer;
begin
  if v_owner is null then
    raise notice 'Nenhum organizador encontrado em auth.users — seed ignorado.';
    return;
  end if;

  insert into public.events (owner_id, name, description, event_date, event_time, location, instructions, status)
  values (
    v_owner,
    'Natal da Família 2026 (exemplo)',
    'Evento fictício para testar a aplicação.',
    '2026-12-24', '19:30', 'Casa da Vó Lurdes (fictícia)',
    'Traga o presente embrulhado e sem etiqueta com o nome de quem vai receber.',
    'registration_open'
  )
  returning id into v_event;

  insert into public.gift_exchange_categories (event_id, name, description, icon, preset, min_value, max_value, instructions, position)
  values (v_event, 'Amigo Doce', 'Troca de chocolates, doces e outras gostosuras.', 'chocolate', 'amigo_doce', 20, 50,
          'Capriche no docinho! Vale chocolate, bombom ou doce caseiro.', 0)
  returning id into v_doce;

  insert into public.gift_exchange_categories (event_id, name, description, icon, preset, min_value, max_value, instructions, position)
  values (v_event, 'Amigo Havaiana', 'Troca de sandálias.', 'flip-flop', 'amigo_havaiana', null, 60,
          'Confira a numeração e as cores preferidas antes de comprar.', 1)
  returning id into v_havaiana;

  insert into public.category_custom_fields (event_id, category_id, label, field_type, is_required, position, help_text)
  values (v_event, v_doce, 'Chocolate favorito', 'text', false, 0, 'Ex.: ao leite, meio amargo, branco')
  returning id into v_choc;
  insert into public.category_custom_fields (event_id, category_id, label, field_type, is_required, position)
  values (v_event, v_doce, 'Doces favoritos', 'text', false, 1)
  returning id into v_sweets;
  insert into public.category_custom_fields (event_id, category_id, label, field_type, is_required, position)
  values (v_event, v_doce, 'Restrições alimentares', 'text', false, 2);

  insert into public.category_custom_fields (event_id, category_id, label, field_type, options, is_required, position)
  values (v_event, v_havaiana, 'Numeração', 'select',
          array['27/28','29/30','31/32','33/34','35/36','37/38','39/40','41/42','43/44','45/46','47/48'], true, 0)
  returning id into v_size;
  insert into public.category_custom_fields (event_id, category_id, label, field_type, is_required, position)
  values (v_event, v_havaiana, 'Cores preferidas', 'text', true, 1)
  returning id into v_colors;

  for i in 1..array_length(v_names, 1) loop
    insert into public.participants (event_id, full_name, nickname, whatsapp_phone)
    values (v_event, v_names[i], v_nicks[i], case when i % 3 = 0 then null else '55859990000' || (10 + i)::text end)
    returning id into v_pid;
    v_ids := v_ids || v_pid;

    insert into public.category_participants (event_id, category_id, participant_id) values (v_event, v_doce, v_pid);
    insert into public.participant_field_values (event_id, participant_id, field_id, value) values (v_event, v_pid, v_choc, v_choc_list[i]);
    if i <> 4 then
      insert into public.participant_field_values (event_id, participant_id, field_id, value) values (v_event, v_pid, v_sweets, 'Brigadeiro e paçoca');
    end if;

    -- 6 of the 8 people also join Amigo Havaiana
    if i <= 6 then
      insert into public.category_participants (event_id, category_id, participant_id) values (v_event, v_havaiana, v_pid);
      insert into public.participant_field_values (event_id, participant_id, field_id, value) values (v_event, v_pid, v_size, v_sizes[i]);
      if i <> 5 then -- one person missing a required field, to demo the warning
        insert into public.participant_field_values (event_id, participant_id, field_id, value) values (v_event, v_pid, v_colors, v_colors_list[i]);
      end if;
    end if;
  end loop;

  -- A fictional couple that cannot draw each other in any category
  insert into public.draw_restrictions (event_id, giver_participant_id, receiver_participant_id, is_bidirectional, note)
  values (v_event, v_ids[1], v_ids[2], true, 'Casal (exemplo)');

  raise notice 'Evento de exemplo criado: %', v_event;
end;
$$;
