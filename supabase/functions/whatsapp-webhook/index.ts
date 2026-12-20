import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

function normalizePhone(value: string) {
  const digits = (value ?? "").replace(/\D/g, "");
  if (/^549(?:11|2[0-9]|3[0-9])/.test(digits)) {
    return digits.replace(/^549/, "54");
  }
  return digits;
}

function describeMessage(message: any) {
  if (message.type === "text") return message.text?.body ?? "";
  if (message.type === "image") return message.image?.caption || "[Imagen recibida]";
  if (message.type === "audio") return "[Audio recibido]";
  if (message.type === "document") return `[Documento recibido: ${message.document?.filename || "sin nombre"}]`;
  if (message.type === "location") {
    const l = message.location;
    return l ? `[Ubicación recibida: ${l.latitude}, ${l.longitude}]` : "[Ubicación recibida]";
  }
  if (message.type === "video") return message.video?.caption || "[Video recibido]";
  return `[Mensaje multimedia recibido: ${message.type || "desconocido"}]`;
}

const TALLY = {
  divorcio: "https://tally.so/r/KYd8Ng",
  alimentos: "https://tally.so/r/VpEl1v",
  comunicacion: "https://tally.so/r/YjDz7N",
  despido: "https://tally.so/r/DqzpGZ",
  accidenteLaboral: "https://tally.so/r/1WV9Kg",
  penal: "https://tally.so/r/ArvBWD",
  accidenteTransito: "https://tally.so/r/jePlkE",
  jubilaciones: "https://tally.so/r/aOd2vq",
};

function normalizeText(text: string) {
  return (text ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function isOutsideBusinessHours() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Buenos_Aires",
    weekday: "short",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const hour = Number(values.hour);
  return ["Sat", "Sun"].includes(values.weekday) || hour < 9 || hour >= 18;
}

function mainMenu(outsideHours = false) {
  const notice = outsideHours
    ? "🌙 *Atención fuera de horario comercial*\nNuestro horario es de Lunes a Viernes de 09:00 a 18:00 hs hora Argentina. Podés completar tu ficha ahora y la abogada la evaluará a primera hora del próximo día hábil.\n-----------------------------------------\n\n"
    : "";
  return `${notice}👋 ¡Hola! Bienvenido/a al *Estudio Jurídico Escobar & Asociados*. ⚖️\n\nPor favor, respondé con el *número* de la opción deseada:\n\n1️⃣ *Iniciar Consulta*\n2️⃣ *Solicitar / Cancelar Turno*\n3️⃣ *Hablar con una Abogada*\n4️⃣ *Horarios y Ubicación*\n5️⃣ *Consultar Estado de Trámite*`;
}

function tallyText(emoji: string, title: string, url: string, sinCargo = false, intro?: string) {
  const cost = sinCargo ? "✅ *Primera evaluación sin cargo.*\n\n" : "\n";
  const text = intro ??
    "Completá este breve formulario confidencial para que la abogada analice tu caso antes de contactarte:";
  return `${emoji} *Ficha de Admisión: ${title}*\n${cost}${text}\n👉 ${url}\n\n_(Una vez enviado, te escribiremos a la brevedad. Escribí *MENU* para volver al inicio)._`;
}

async function processBotReply(
  text: string,
  ctx: { conversationId: string; currentState: string; tempData: Record<string, unknown> },
) {
  const normalized = normalizeText(text);
  let state = ctx.currentState || "MENU";
  let tempData = ctx.tempData && typeof ctx.tempData === "object" ? { ...ctx.tempData } : {};
  const humanKeywords = ["asesor", "humano", "asesora", "hablar con una persona"];

  if (humanKeywords.some((word) => normalized.includes(word))) {
    return { human: true, text: null, nextState: "MENU", tempData: {} };
  }

  if (["menu", "0", "hola", "buenas", "buen dia", "buenas tardes", "buenas noches"].includes(normalized) ||
      normalized.startsWith("hola ")) {
    const outside = isOutsideBusinessHours();
    state = "MENU";
    tempData = { warnedOutOfHours: outside };
    return { human: false, text: mainMenu(outside), nextState: state, tempData };
  }

  if (!["ESPERANDO_NOMBRE_TRAMITE", "ESPERANDO_NOMBRE_CANCELACION"].includes(state)) {
    if (normalized.includes("divorcio")) return { human: false, text: tallyText("👨‍👩‍👧‍👦", "Divorcio / Separación", TALLY.divorcio, true), nextState: "POST_TALLY", tempData: {} };
    if (normalized.includes("alimento") || normalized.includes("cuota")) return { human: false, text: tallyText("👨‍👩‍👧‍👦", "Alimentos y Cuota Alimentaria", TALLY.alimentos, true), nextState: "POST_TALLY", tempData: {} };
    if (normalized.includes("comunicacion") || normalized.includes("comunicacion") || normalized.includes("visita")) return { human: false, text: tallyText("👨‍👩‍👧‍👦", "Régimen de Comunicación y Contacto", TALLY.comunicacion, true), nextState: "POST_TALLY", tempData: {} };
    if (normalized.includes("despido")) return { human: false, text: tallyText("💼", "Laboral – Despido", TALLY.despido, true), nextState: "POST_TALLY", tempData: {} };
    if (normalized.includes("accidente laboral") || normalized.includes("art")) return { human: false, text: tallyText("🏥", "Laboral – Accidente de Trabajo (ART)", TALLY.accidenteLaboral, true), nextState: "POST_TALLY", tempData: {} };
    if (normalized.includes("transito") || normalized.includes("choque")) return { human: false, text: tallyText("🚗", "Accidentes de Tránsito", TALLY.accidenteTransito, false, "Completá tus datos personales en esta ficha y una profesional del estudio jurídico se pondrá en contacto con vos dentro de las próximas *24 hs*:"), nextState: "POST_TALLY", tempData: {} };
    if (normalized.includes("penal") || normalized.includes("detencion") || normalized.includes("denuncia")) return { human: false, text: tallyText("⚖️", "Derecho Penal", TALLY.penal), nextState: "POST_TALLY", tempData: {} };
    if (normalized.includes("jubilacion") || normalized.includes("pension")) return { human: false, text: tallyText("👵", "Jubilaciones y Pensiones", TALLY.jubilaciones, false, "Completá esta breve ficha indicando si tenés aportes realizados para que la especialista del estudio evalúe tu caso:"), nextState: "POST_TALLY", tempData: {} };
  }

  switch (state) {
    case "ESPERANDO_TIPO_CONSULTA":
      if (normalized === "1" || normalized.includes("familia")) {
        return { human: false, text: "👨‍👩‍👧‍👦 *Derecho de Familia*\nSeleccioná:\n\nA️⃣ *Divorcio / Separación*\nB️⃣ *Alimentos y Cuota Alimentaria*\nC️⃣ *Régimen de Comunicación y Contacto*\n\nRespondé *A*, *B* o *C*.", nextState: "SUBMENU_FAMILIA", tempData };
      }
      if (normalized === "2" || normalized.includes("laboral") || normalized.includes("trabajo") || normalized.includes("art")) {
        return { human: false, text: "💼 *Derecho Laboral / ART*\n\nA️⃣ *Despido*\nB️⃣ *Accidente de Trabajo (ART)*\n\nRespondé *A* o *B*.", nextState: "SUBMENU_LABORAL", tempData };
      }
      if (normalized === "3" || normalized.includes("penal")) return { human: false, text: tallyText("⚖️", "Derecho Penal", TALLY.penal), nextState: "POST_TALLY", tempData: {} };
      if (normalized === "4" || normalized.includes("transito") || normalized.includes("accidente")) return { human: false, text: tallyText("🚗", "Accidentes de Tránsito", TALLY.accidenteTransito, false, "Completá tus datos personales y una profesional del estudio se pondrá en contacto con vos dentro de las próximas *24 hs*:"), nextState: "POST_TALLY", tempData: {} };
      if (normalized === "5" || normalized.includes("jubilacion") || normalized.includes("pension")) return { human: false, text: tallyText("👵", "Jubilaciones y Pensiones", TALLY.jubilaciones, false, "Completá esta breve ficha indicando si tenés aportes realizados:"), nextState: "POST_TALLY", tempData: {} };
      if (normalized === "6" || normalized.includes("sucesion") || normalized.includes("herencia")) return { human: true, text: null, nextState: "MENU", tempData: {} };
      return { human: false, text: "⚠️ Opción no válida. Respondé con un número del *1 al 6*.", nextState: state, tempData };

    case "SUBMENU_FAMILIA":
      if (normalized === "a" || normalized.includes("divorcio")) return { human: false, text: tallyText("👨‍👩‍👧‍👦", "Divorcio / Separación", TALLY.divorcio, true), nextState: "POST_TALLY", tempData: {} };
      if (normalized === "b" || normalized.includes("alimento") || normalized.includes("cuota")) return { human: false, text: tallyText("👨‍👩‍👧‍👦", "Alimentos y Cuota Alimentaria", TALLY.alimentos, true), nextState: "POST_TALLY", tempData: {} };
      if (normalized === "c" || normalized.includes("comunicacion") || normalized.includes("contacto")) return { human: false, text: tallyText("👨‍👩‍👧‍👦", "Régimen de Comunicación y Contacto", TALLY.comunicacion, true), nextState: "POST_TALLY", tempData: {} };
      return { human: false, text: "⚠️ Respondé *A*, *B* o *C*, o escribí *MENU*. ", nextState: state, tempData };

    case "SUBMENU_LABORAL":
      if (normalized === "a" || normalized.includes("despido")) return { human: false, text: tallyText("💼", "Laboral – Despido", TALLY.despido, true), nextState: "POST_TALLY", tempData: {} };
      if (normalized === "b" || normalized.includes("accidente") || normalized.includes("art")) return { human: false, text: tallyText("🏥", "Laboral – Accidente de Trabajo (ART)", TALLY.accidenteLaboral, true), nextState: "POST_TALLY", tempData: {} };
      return { human: false, text: "⚠️ Respondé *A* o *B*, o escribí *MENU*. ", nextState: state, tempData };

    case "SUBMENU_ABOGADO":
      if (normalized === "a" || normalized.includes("romina") || normalized.includes("laboral") || normalized.includes("familia") || normalized.includes("sucesion")) {
        return { human: false, text: "✅ Tu consulta fue preparada para derivación a la *Dra. Romina*. Una abogada del estudio podrá atenderte dentro del horario de atención.", nextState: "MENU", tempData: {} };
      }
      if (normalized === "b" || normalized.includes("flavia") || normalized.includes("penal") || normalized.includes("transito") || normalized.includes("jubilacion")) {
        return { human: false, text: "✅ Tu consulta fue preparada para derivación a la *Dra. Flavia*. Una abogada del estudio podrá atenderte dentro del horario de atención.", nextState: "MENU", tempData: {} };
      }
      return { human: false, text: "⚠️ Respondé *A* para Dra. Romina o *B* para Dra. Flavia.", nextState: state, tempData };

    case "SUBMENU_ESTADO_TRAMITE": {
      const areas: Record<string, { area: string; abogada: string }> = {
        "1": { area: "Laboral", abogada: "ROMINA" },
        "2": { area: "Familia", abogada: "ROMINA" },
        "3": { area: "Penal", abogada: "FLAVIA" },
        "4": { area: "Jubilaciones", abogada: "FLAVIA" },
        "5": { area: "Accidentes", abogada: "FLAVIA" },
      };
      let selected = areas[normalized];
      if (!selected) {
        if (normalized.includes("laboral")) selected = areas["1"];
        else if (normalized.includes("familia")) selected = areas["2"];
        else if (normalized.includes("penal")) selected = areas["3"];
        else if (normalized.includes("jubilacion")) selected = areas["4"];
        else if (normalized.includes("accidente")) selected = areas["5"];
      }
      if (!selected) return { human: false, text: "⚠️ Respondé con un número del *1 al 5*.", nextState: state, tempData };
      tempData = { ...tempData, tramiteArea: selected.area, tramiteAbogada: selected.abogada };
      return { human: false, text: `📂 *Consulta Estado de Trámite (${selected.area})*\n\nPor favor, escribinos tu *Nombre y Apellido completo*.`, nextState: "ESPERANDO_NOMBRE_TRAMITE", tempData };
    }

    case "ESPERANDO_NOMBRE_TRAMITE": {
      const name = text.trim();
      if (name.length < 3) return { human: false, text: "⚠️ Escribí tu *Nombre y Apellido completo*.", nextState: state, tempData };
      const area = String(tempData.tramiteArea || "General");
      const abogada = tempData.tramiteAbogada === "FLAVIA" ? "Flavia" : "Romina";
      return { human: true, text: null, nextState: "MENU", tempData: { tramiteArea: area, tramiteAbogada: abogada, tramiteNombre: name } };
    }

    case "SUBMENU_TURNOS":
      if (normalized === "a" || normalized.includes("agendar") || normalized.includes("nuevo")) {
        return { human: true, text: null, nextState: "MENU", tempData: {} };
      }
      if (normalized === "b" || normalized.includes("cancelar")) {
        return { human: false, text: "❌ *Cancelar Turno*\n\nEscribinos tu *nombre y apellido completo*.", nextState: "ESPERANDO_NOMBRE_CANCELACION", tempData };
      }
      return { human: false, text: "⚠️ Respondé *A* para solicitar turno o *B* para cancelar.", nextState: state, tempData };

    case "ESPERANDO_NOMBRE_CANCELACION":
      if (text.trim().length < 2) return { human: false, text: "⚠️ Escribí tu nombre y apellido completo.", nextState: state, tempData };
      return { human: true, text: null, nextState: "MENU", tempData: {} };

    case "POST_TALLY":
      if (["si", "si", "s", "quiero", "otra", "otra consulta", "dale", "ok"].includes(normalized)) {
        const outside = isOutsideBusinessHours();
        tempData = { warnedOutOfHours: outside };
        return { human: false, text: mainMenu(outside), nextState: "MENU", tempData };
      }
      if (["no", "n", "nada", "listo", "gracias", "muchas gracias", "no gracias"].includes(normalized)) {
        return { human: false, text: "🙏 *¡Muchas gracias por comunicarte con Estudio Jurídico Escobar & Asociados!*\n\nLa abogada se va a contactar con vos dentro de nuestro horario de atención: Lunes a Viernes de 09:00 a 18:00 hs.", nextState: "MENU", tempData: {} };
      }
      return { human: false, text: "Respondé *SÍ* si querés hacer otra consulta, o *NO* para finalizar.", nextState: state, tempData };

    case "MENU":
    default:
      if (["1", "consulta", "consultas", "iniciar consulta"].includes(normalized)) {
        return { human: false, text: "📋 *Seleccioná la materia de tu consulta:*\n\n1️⃣ Familia\n2️⃣ Laboral\n3️⃣ Derecho Penal\n4️⃣ Accidentes de Tránsito\n5️⃣ Jubilaciones y Pensiones\n6️⃣ Sucesiones\n\nRespondé con el número del 1 al 6.", nextState: "ESPERANDO_TIPO_CONSULTA", tempData };
      }
      if (["2", "turno", "turnos", "agendar"].includes(normalized)) {
        return { human: false, text: "📅 *Gestión de Turnos*\n\nA️⃣ Solicitar Nuevo Turno\nB️⃣ Cancelar Turno Existente\n\nRespondé *A* o *B*. ", nextState: "SUBMENU_TURNOS", tempData };
      }
      if (["3", "abogado", "abogada", "hablar con un abogado", "hablar con una abogada"].includes(normalized)) {
        return { human: false, text: "👩‍⚖️ *Hablar con una Abogada*\n\nA️⃣ Dra. Romina — Laboral, Familia o Sucesiones\nB️⃣ Dra. Flavia — Penal, Accidentes de Tránsito o Jubilaciones\n\nRespondé *A* o *B*. ", nextState: "SUBMENU_ABOGADO", tempData };
      }
      if (["4", "horarios", "ubicacion", "horarios y ubicacion"].includes(normalized)) {
        const address = Deno.env.get("STUDIO_ADDRESS") ?? "Almirante Guillermo Brown 2371, B1888 Florencio Varela, Provincia de Buenos Aires";
        const maps = Deno.env.get("STUDIO_MAPS_URL") ?? "https://www.google.com/maps/search/?api=1&query=Almirante+Guillermo+Brown+2371,+B1888+Florencio+Varela,+Provincia+de+Buenos+Aires";
        return { human: false, text: `📍 *Horarios y Ubicación*\n\n🕒 Lunes a Viernes de 09:00 a 18:00 hs.\n🏢 ${address}\n🗺️ ${maps}\n\nEscribí *MENU* para volver al inicio.`, nextState: "MENU", tempData };
      }
      if (["5", "estado", "tramite", "estado de tramite"].includes(normalized)) {
        return { human: false, text: "📂 *Consultar Estado de Trámite*\n\n1️⃣ Laboral\n2️⃣ Familia\n3️⃣ Penal\n4️⃣ Jubilaciones\n5️⃣ Accidentes\n\nRespondé con el número del 1 al 5.", nextState: "SUBMENU_ESTADO_TRAMITE", tempData };
      }
      const outside = isOutsideBusinessHours() && !tempData.warnedOutOfHours;
      if (outside) tempData = { warnedOutOfHours: true };
      return { human: false, text: mainMenu(outside), nextState: "MENU", tempData };
  }
}

async function sendGraphMessage(phoneNumberId: string, accessToken: string, to: string, text: string) {
  const response = await fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { body: text },
    }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`Meta ${response.status}: ${data.error?.message ?? JSON.stringify(data)}`);
  return data;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const verifyToken = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");

    if (mode === "subscribe" && verifyToken && challenge) {
      const { data, error } = await supabase
        .from("whatsapp_canales")
        .select("id")
        .eq("verify_token", verifyToken)
        .eq("active", true)
        .limit(1)
        .maybeSingle();
      if (!error && data) return new Response(challenge, { status: 200 });
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  let body: any;
  try {
    body = await req.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  try {
    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value ?? {};
        if (!value.messages?.length) continue;

        const phoneNumberId = value.metadata?.phone_number_id;
        if (!phoneNumberId) continue;

        const { data: channel, error: channelError } = await supabase
          .from("whatsapp_canales")
          .select("empresa_id, phone_number_id, access_token")
          .eq("phone_number_id", phoneNumberId)
          .eq("active", true)
          .maybeSingle();
        if (channelError || !channel) {
          console.error("Canal WhatsApp no encontrado", { phoneNumberId, channelError });
          continue;
        }

        const profileName = value.contacts?.[0]?.profile?.name ?? null;
        for (const message of value.messages ?? []) {
          const phone = normalizePhone(message.from);
          if (!phone) continue;

          const { data: existingContact } = await supabase
            .from("contactos")
            .select("*")
            .eq("empresa_id", channel.empresa_id)
            .eq("phone_number", phone)
            .maybeSingle();

          let contact = existingContact;
          if (!contact) {
            const { data: config } = await supabase
              .from("configuracion_empresa")
              .select("default_area")
              .eq("empresa_id", channel.empresa_id)
              .maybeSingle();

            const { data: createdContact, error: contactError } = await supabase
              .from("contactos")
              .insert({
                empresa_id: channel.empresa_id,
                name: profileName || phone,
                phone_number: phone,
                email: "",
                area: config?.default_area || "General",
                tags: [],
                notes: "",
                assigned_to: null,
                conversation_count: 1,
              })
              .select("*")
              .single();
            if (contactError) {
              console.error("Error creando contacto", contactError);
              continue;
            }
            contact = createdContact;
          }

          const { data: openConversation } = await supabase
            .from("conversaciones")
            .select("*")
            .eq("empresa_id", channel.empresa_id)
            .eq("phone_number", phone)
            .neq("status", "closed")
            .order("last_message_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          let conversation = openConversation;
          if (!conversation) {
            const { data: config } = await supabase
              .from("configuracion_empresa")
              .select("auto_greeting_enabled")
              .eq("empresa_id", channel.empresa_id)
              .maybeSingle();
            const botActive = config?.auto_greeting_enabled === true;

            const { data: createdConversation, error: conversationError } = await supabase
              .from("conversaciones")
              .insert({
                empresa_id: channel.empresa_id,
                contact_id: contact.id,
                contact_name: contact.name,
                phone_number: phone,
                bot_active: botActive,
                area: contact.area || "General",
                assigned_to: null,
                status: botActive ? "bot_active" : "unassigned",
                unread_count: 0,
                last_message_preview: "",
                last_message_at: new Date().toISOString(),
                tags: contact.tags || [],
              })
              .select("*")
              .single();
            if (conversationError) {
              console.error("Error creando conversación", conversationError);
              continue;
            }
            conversation = createdConversation;
          }

          const content = describeMessage(message);
          const timestamp = message.timestamp
            ? new Date(Number(message.timestamp) * 1000).toISOString()
            : new Date().toISOString();

          await supabase.from("mensajes").insert({
            empresa_id: channel.empresa_id,
            conversation_id: conversation.id,
            sender_type: "client",
            sender_name: contact.name,
            content,
            attachment_name: null,
            attachment_size: null,
            timestamp,
          });

          await supabase
            .from("conversaciones")
            .update({
              last_message_preview: content,
              last_message_at: timestamp,
              unread_count: (conversation.unread_count || 0) + 1,
            })
            .eq("id", conversation.id)
            .eq("empresa_id", channel.empresa_id);

          if (conversation.bot_active && conversation.status !== "in_attention") {
            const bot = await processBotReply(content, {
              conversationId: conversation.id,
              currentState: conversation.current_state || "MENU",
              tempData: conversation.temp_data || {},
            });
            await supabase
              .from("conversaciones")
              .update({
                current_state: bot.nextState,
                temp_data: bot.tempData || {},
              })
              .eq("id", conversation.id)
              .eq("empresa_id", channel.empresa_id);
            if (bot.human) {
              await supabase
                .from("conversaciones")
                .update({ status: "human_requested", bot_active: false })
                .eq("id", conversation.id)
                .eq("empresa_id", channel.empresa_id);

              await supabase.from("mensajes").insert({
                empresa_id: channel.empresa_id,
                conversation_id: conversation.id,
                sender_type: "system",
                sender_name: "Sistema",
                content: "La conversación fue derivada a un asesor humano.",
                timestamp: new Date().toISOString(),
              });
              await supabase.from("notificaciones").insert({
                empresa_id: channel.empresa_id,
                title: "Solicitud de atención humana",
                description: `${contact.name} pidió hablar con un asesor.`,
                timestamp: new Date().toISOString(),
                read: false,
                conversation_id: conversation.id,
                type: "human_request",
              });
            } else if (bot.text) {
              try {
                await sendGraphMessage(channel.phone_number_id, channel.access_token, phone, bot.text);
                await supabase.from("mensajes").insert({
                  empresa_id: channel.empresa_id,
                  conversation_id: conversation.id,
                  sender_type: "bot",
                  sender_name: "Asistente automático",
                  content: bot.text,
                  timestamp: new Date().toISOString(),
                });
                await supabase
                  .from("conversaciones")
                  .update({ last_message_preview: bot.text, last_message_at: new Date().toISOString() })
                  .eq("id", conversation.id)
                  .eq("empresa_id", channel.empresa_id);
              } catch (error) {
                console.error("Error enviando respuesta del bot", error);
              }
            }
          } else {
            const { data: config } = await supabase
              .from("configuracion_empresa")
              .select("notify_new_conversation")
              .eq("empresa_id", channel.empresa_id)
              .maybeSingle();
            if (config?.notify_new_conversation) {
              await supabase.from("notificaciones").insert({
                empresa_id: channel.empresa_id,
                title: "Nuevo mensaje",
                description: `${contact.name}: ${content}`,
                timestamp: new Date().toISOString(),
                read: false,
                conversation_id: conversation.id,
                type: "new_message",
              });
            }
          }
        }
      }
    }
  } catch (error) {
    console.error("Error procesando webhook de WhatsApp", error);
  }

  return new Response("EVENT_RECEIVED", { status: 200 });
});
