/**
 * Controlador de la lógica del bot de WhatsApp - Estudio Jurídico Escobar & Asociados
 * Flujo optimizado con formularios Tally, derivación por abogada (Romina / Flavia), estado de trámite y Chatwoot.
 */

import {
  getOrCreateConversation,
  setConversationState,
  resetConversation,
} from '../services/conversationState.service.js';

import { sendCancellationEmail } from '../services/email.service.js';
import { sendWhatsAppMessage } from '../services/whatsapp.service.js';
import { handoffToHumanInChatwoot } from '../services/services/chatwoot.service.js';
import { processHandoff } from '../services/handoff.service.js';

// ============================================================
// CONFIGURACIÓN DE ENLACES, TELÉFONOS Y DATOS DEL ESTUDIO
// ============================================================
const FORMULARIOS_TALLY = {
  // Familia
  DIVORCIO: 'https://tally.so/r/KYd8Ng',
  ALIMENTOS: 'https://tally.so/r/VpEl1v',
  COMUNICACION: 'https://tally.so/r/YjDz7N',
  // Laboral
  DESPIDO: 'https://tally.so/r/DqzpGZ',
  ACCIDENTE_LABORAL: 'https://tally.so/r/1WV9Kg',
  // Otras materias
  PENAL: 'https://tally.so/r/ArvBWD',
  ACCIDENTE_TRANSITO: 'https://tally.so/r/jePlkE',
  JUBILACIONES: 'https://tally.so/r/aOd2vq',
};

const TELEFONOS_ABOGADAS = {
  ROMINA: process.env.STUDIO_PHONE || '5491132109923',
  FLAVIA: process.env.FLAVIA_PHONE || '5491149284939',
};

const DIRECCION_ESTUDIO =
  process.env.STUDIO_ADDRESS ||
  'Almirante Guillermo Brown 2371, B1888 Florencio Varela, Provincia de Buenos Aires';

const LINK_GOOGLE_MAPS =
  process.env.STUDIO_MAPS_URL ||
  'https://www.google.com/maps/search/?api=1&query=Almirante+Guillermo+Brown+2371,+B1888+Florencio+Varela,+Provincia+de+Buenos+Aires';

// ============================================================
// PROCESADOR PRINCIPAL
// ============================================================
export async function processUserMessage(phoneNumber, incomingText) {
  const normalizedText = incomingText
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const conversation = getOrCreateConversation(phoneNumber);
  const { state, tempData } = conversation;

  // 1. COMANDO GLOBAL: Volver al menú principal en cualquier momento
  const saludosYMenu = ['menu', 'menú', '0', 'hola', 'buenas', 'buen dia', 'buen día', 'buenas tardes', 'buenas noches'];
  if (saludosYMenu.includes(normalizedText)) {
    resetConversation(phoneNumber);
    const avisoHorario = esFueraDeHorario();
    setConversationState(phoneNumber, 'MENU', { warnedOutOfHours: avisoHorario });
    return mensajeMenuPrincipal(avisoHorario);
  }

  const handoffRequested =
    normalizedText === '3' ||
    normalizedText.includes('hablar con un abogado') ||
    /\basesor\b|\babogado\b|\babogada\b/.test(normalizedText);

  if (handoffRequested) {
    setConversationState(phoneNumber, 'HANDOFF_ABOGADO');
    try {
      await processHandoff({
        phoneNumber,
        reason: incomingText,
        lastMessage: incomingText,
        name: null,
      });
    } catch (error) {
      console.error('⚠️ Error registrando el handoff en Supabase:', error.message);
    }

    return `✅ Tu consulta fue derivada a un abogado del estudio.\n\n` +
      `Un miembro del equipo se va a contactar con vos a la brevedad dentro de nuestro horario de atención ` +
      `(Lunes a Viernes de 09:00 a 18:00 hs).`;
  }

  // 2. ATAJOS DIRECTOS POR PALABRA CLAVE (solo si no está escribiendo su nombre)
  if (!['ESPERANDO_NOMBRE_TRAMITE', 'ESPERANDO_NOMBRE_CANCELACION'].includes(state)) {
    if (normalizedText.includes('divorcio')) {
      resetConversation(phoneNumber);
      return respuestaConFormulario('👨‍👩‍👧‍👦', 'Divorcio / Separación', FORMULARIOS_TALLY.DIVORCIO, true);
    }
    if (normalizedText.includes('alimento') || normalizedText.includes('cuota')) {
      resetConversation(phoneNumber);
      return respuestaConFormulario('👨‍👩‍👧‍👦', 'Alimentos y Cuota Alimentaria', FORMULARIOS_TALLY.ALIMENTOS, true);
    }
    if (normalizedText.includes('comunicacion') || normalizedText.includes('comunicación') || normalizedText.includes('visita')) {
      resetConversation(phoneNumber);
      return respuestaConFormulario('👨‍👩‍👧‍👦', 'Régimen de Comunicación y Contacto', FORMULARIOS_TALLY.COMUNICACION, true);
    }
    if (normalizedText.includes('despido')) {
      resetConversation(phoneNumber);
      return respuestaConFormulario('💼', 'Laboral – Despido', FORMULARIOS_TALLY.DESPIDO, true);
    }
    if (normalizedText.includes('transito') || normalizedText.includes('tránsito') || normalizedText.includes('choque')) {
      resetConversation(phoneNumber);
      return respuestaConFormulario(
        '🚗',
        'Accidentes de Tránsito',
        FORMULARIOS_TALLY.ACCIDENTE_TRANSITO,
        false,
        'Completá tus datos personales en esta ficha y una profesional del estudio jurídico se pondrá en contacto con vos dentro de las próximas *24 hs*:'
      );
    }
    if (normalizedText.includes('penal') || normalizedText.includes('detencion') || normalizedText.includes('detención') || normalizedText.includes('denuncia')) {
      resetConversation(phoneNumber);
      return respuestaConFormulario('⚖️', 'Derecho Penal', FORMULARIOS_TALLY.PENAL, false);
    }
    if (normalizedText.includes('jubilacion') || normalizedText.includes('jubilación') || normalizedText.includes('pension') || normalizedText.includes('pensión')) {
      resetConversation(phoneNumber);
      return respuestaConFormulario(
        '👵',
        'Jubilaciones y Pensiones',
        FORMULARIOS_TALLY.JUBILACIONES,
        false,
        'Completá esta breve ficha indicando si tenés aportes realizados para que la especialista del estudio evalúe tu caso y se comunique con vos:'
      );
    }
  }

  // 3. MÁQUINA DE ESTADOS
  switch (state) {
    // --------------------------------------------------------
    // ESTADO: ESPERANDO_TIPO_CONSULTA (Opciones 1 a 6)
    // --------------------------------------------------------
    case 'ESPERANDO_TIPO_CONSULTA': {
      if (normalizedText === '1' || normalizedText.includes('familia')) {
        setConversationState(phoneNumber, 'SUBMENU_FAMILIA');
        return `👨‍👩‍👧‍👦 *Derecho de Familia*\n` +
          `✅ *Primera evaluación sin cargo.*\n\n` +
          `Seleccioná el motivo específico de tu consulta para enviarte la ficha correspondiente:\n\n` +
          `🅰️ *Divorcio / Separación*\n` +
          `🅱️ *Alimentos y Cuota Alimentaria*\n` +
          `©️ *Régimen de Comunicación y Contacto* (escribí *C*)\n\n` +
          `Respondé con la letra *A*, *B* o *C* _(o escribí *MENU* para volver atrás)_`;
      }

      if (['2', 'laboral', 'trabajo', 'art'].some(k => normalizedText.includes(k))) {
        setConversationState(phoneNumber, 'SUBMENU_LABORAL');
        return `💼 *Derecho Laboral / ART*\n` +
          `✅ *Consulta laboral sin cargo.*\n\n` +
          `Indicá el motivo de tu consulta para enviarte la ficha correspondiente:\n\n` +
          `🅰️ *Despido*\n` +
          `🅱️ *Accidente de Trabajo (ART)*\n\n` +
          `Respondé con la letra *A* o *B* _(o escribí *MENU* para volver atrás)_`;
      }

      if (normalizedText === '3' || normalizedText.includes('penal')) {
        resetConversation(phoneNumber);
        return respuestaConFormulario('⚖️', 'Derecho Penal', FORMULARIOS_TALLY.PENAL, false);
      }

      if (['4', 'transito', 'tránsito', 'accidente'].some(k => normalizedText.includes(k))) {
        resetConversation(phoneNumber);
        return respuestaConFormulario(
          '🚗',
          'Accidentes de Tránsito',
          FORMULARIOS_TALLY.ACCIDENTE_TRANSITO,
          false,
          'Completá tus datos personales en esta ficha y una profesional del estudio jurídico se pondrá en contacto con vos dentro de las próximas *24 hs*:'
        );
      }

      if (['5', 'jubilacion', 'jubilación', 'pension', 'pensión'].some(k => normalizedText.includes(k))) {
        resetConversation(phoneNumber);
        return respuestaConFormulario(
          '👵',
          'Jubilaciones y Pensiones',
          FORMULARIOS_TALLY.JUBILACIONES,
          false,
          'Completá esta breve ficha indicando si tenés aportes realizados para que la especialista del estudio evalúe tu caso y se comunique con vos:'
        );
      }

      if (['6', 'sucesion', 'sucesión', 'sucesiones', 'herencia'].some(k => normalizedText.includes(k))) {
        resetConversation(phoneNumber);
        await notificarConsultaGeneral(
          phoneNumber,
          '📜 Consulta por Sucesiones (Dra. Romina - Coordinar cita / Consulta Arancelada)',
          'ROMINA'
        );

        return `📜 *Consulta por Sucesiones*\n\n` +
          `💳 *Esta consulta técnica tiene honorarios profesionales* *(descontables si iniciás la sucesión con el estudio)*.\n\n` +
          `Ya notificamos a la Dra. Romina sobre tu consulta para coordinar un día y horario de entrevista con vos.\n\n` +
          `_(Escribí *MENU* para volver al inicio)._`;
      }

      return `⚠️ Opción no válida.\n\n` +
        `Respondé con un *número del 1 al 6* según tu consulta, o escribí *MENU* para volver atrás.`;
    }

    // --------------------------------------------------------
    // ESTADO: SUBMENU_FAMILIA (3 formularios)
    // --------------------------------------------------------
    case 'SUBMENU_FAMILIA': {
      if (normalizedText === 'a' || normalizedText.includes('divorcio')) {
        resetConversation(phoneNumber);
        return respuestaConFormulario('👨‍👩‍👧‍👦', 'Divorcio / Separación', FORMULARIOS_TALLY.DIVORCIO, true);
      }

      if (normalizedText === 'b' || normalizedText.includes('alimento') || normalizedText.includes('cuota')) {
        resetConversation(phoneNumber);
        return respuestaConFormulario('👨‍👩‍👧‍👦', 'Alimentos y Cuota Alimentaria', FORMULARIOS_TALLY.ALIMENTOS, true);
      }

      if (normalizedText === 'c' || normalizedText.includes('comunicacion') || normalizedText.includes('comunicación') || normalizedText.includes('contacto')) {
        resetConversation(phoneNumber);
        return respuestaConFormulario('👨‍👩‍👧‍👦', 'Régimen de Comunicación y Contacto', FORMULARIOS_TALLY.COMUNICACION, true);
      }

      return `⚠️ Opción no válida.\n\n` +
        `Por favor respondé con la letra *A* (Divorcio), *B* (Alimentos) o *C* (Régimen de Comunicación), o escribí *MENU* para volver al inicio.`;
    }

    // --------------------------------------------------------
    // ESTADO: SUBMENU_LABORAL (2 formularios separados)
    // --------------------------------------------------------
    case 'SUBMENU_LABORAL': {
      if (normalizedText === 'a' || normalizedText.includes('despido')) {
        resetConversation(phoneNumber);
        return respuestaConFormulario('💼', 'Laboral – Despido', FORMULARIOS_TALLY.DESPIDO, true);
      }

      if (normalizedText === 'b' || normalizedText.includes('accidente') || normalizedText.includes('art')) {
        resetConversation(phoneNumber);
        return respuestaConFormulario('🏥', 'Laboral – Accidente de Trabajo (ART)', FORMULARIOS_TALLY.ACCIDENTE_LABORAL, true);
      }

      return `⚠️ Opción no válida.\n\n` +
        `Por favor respondé con la letra *A* (Despido) o *B* (Accidente de Trabajo), o escribí *MENU* para volver al inicio.`;
    }

    // --------------------------------------------------------
    // ESTADO: SUBMENU_ABOGADO (Derivación directa a Romina o Flavia)
    // --------------------------------------------------------
    case 'SUBMENU_ABOGADO': {
      if (
        normalizedText === 'a' ||
        normalizedText.includes('romina') ||
        normalizedText.includes('laboral') ||
        normalizedText.includes('familia') ||
        normalizedText.includes('sucesion') ||
        normalizedText.includes('sucesión')
      ) {
        resetConversation(phoneNumber);
        await notificarConsultaGeneral(
          phoneNumber,
          '🚨 ALERTA DE PRIORIDAD: Solicita hablar con Dra. Romina (Laboral / Familia / Sucesiones)',
          'ROMINA'
        );

        return `🚨 *Solicitud de Atención Prioritaria*\n\n` +
          `Ya notificamos a la *Dra. Romina* sobre tu consulta para que se comunique con vos a la brevedad dentro de nuestro horario de atención (Lunes a Viernes de 09:00 a 18:00 hs).`;
      }

      if (
        normalizedText === 'b' ||
        normalizedText.includes('flavia') ||
        normalizedText.includes('penal') ||
        normalizedText.includes('transito') ||
        normalizedText.includes('tránsito') ||
        normalizedText.includes('jubilacion') ||
        normalizedText.includes('jubilación')
      ) {
        resetConversation(phoneNumber);
        await notificarConsultaGeneral(
          phoneNumber,
          '🚨 ALERTA DE PRIORIDAD: Solicita hablar con Dra. Flavia (Penal / Accidentes de Tránsito / Jubilaciones)',
          'FLAVIA'
        );

        return `🚨 *Solicitud de Atención Prioritaria*\n\n` +
          `Ya notificamos a la *Dra. Flavia* sobre tu consulta para que se comunique con vos a la brevedad dentro de nuestro horario de atención (Lunes a Viernes de 09:00 a 18:00 hs).`;
      }

      return `⚠️ Opción no válida.\n\n` +
        `Respondé con la letra *A* (Dra. Romina) o *B* (Dra. Flavia), o escribí *MENU* para volver al inicio.`;
    }

    // --------------------------------------------------------
    // ESTADO: SUBMENU_ESTADO_TRAMITE (Elige fuero -> pide Nombre y Apellido)
    // --------------------------------------------------------
    case 'SUBMENU_ESTADO_TRAMITE': {
      let area = null;
      let abogada = 'ROMINA';

      if (normalizedText === '1' || normalizedText.includes('laboral')) {
        area = 'Laboral';
        abogada = 'ROMINA';
      } else if (normalizedText === '2' || normalizedText.includes('familia')) {
        area = 'Familia';
        abogada = 'ROMINA';
      } else if (normalizedText === '3' || normalizedText.includes('penal')) {
        area = 'Penal';
        abogada = 'FLAVIA';
      } else if (normalizedText === '4' || normalizedText.includes('jubilacion') || normalizedText.includes('jubilación')) {
        area = 'Jubilaciones';
        abogada = 'FLAVIA';
      } else if (normalizedText === '5' || normalizedText.includes('accidente')) {
        area = 'Accidentes';
        abogada = 'FLAVIA';
      }

      if (!area) {
        return `⚠️ Opción no válida.\n\n` +
          `Respondé con un *número del 1 al 5* según tu expediente, o escribí *MENU* para volver al inicio.`;
      }

      setConversationState(phoneNumber, 'ESPERANDO_NOMBRE_TRAMITE', {
        tramiteArea: area,
        tramiteAbogada: abogada,
      });

      return `📂 *Consulta Estado de Trámite (${area})*\n\n` +
        `Por favor, escribinos tu *Nombre y Apellido completo* para ubicar tu expediente y derivarte directamente con la abogada.\n\n` +
        `_(Tomaremos este número de WhatsApp como contacto, o podés aclararlo junto a tu nombre)._`;
    }

    // --------------------------------------------------------
    // ESTADO: ESPERANDO_NOMBRE_TRAMITE -> Directo a Chatwoot y Abogada
    // --------------------------------------------------------
    case 'ESPERANDO_NOMBRE_TRAMITE': {
      const nombreCliente = incomingText.trim();
      if (nombreCliente.length < 3) {
        return `⚠️ Por favor, escribí tu *Nombre y Apellido completo* para poder derivarte.\n\n_(O escribí *MENU* para volver atrás)._`;
      }

      const area = tempData?.tramiteArea || 'General';
      const abogada = tempData?.tramiteAbogada || 'ROMINA';
      const nombreFormateado = capitalizar(nombreCliente);

      resetConversation(phoneNumber);

      await notificarConsultaGeneral(
        phoneNumber,
        `📂 ESTADO DE TRÁMITE (${area}) | Cliente: ${nombreFormateado}`,
        abogada,
        nombreFormateado
      );

      return `✅ *¡Listo, ${nombreFormateado}!*\n\n` +
        `Ya derivamos tu consulta por el estado de tu trámite de *${area}* directamente a la *Dra. ${abogada === 'FLAVIA' ? 'Flavia' : 'Romina'}* junto con tus datos de contacto.\n\n` +
        `Te responderá por este medio a la brevedad dentro de nuestro horario de atención (Lunes a Viernes de 09:00 a 18:00 hs).`;
    }

    // --------------------------------------------------------
    // ESTADO: SUBMENU_TURNOS (Coordinación manual por Romina)
    // --------------------------------------------------------
    case 'SUBMENU_TURNOS': {
      if (normalizedText === 'a' || normalizedText.includes('agendar') || normalizedText.includes('nuevo')) {
        resetConversation(phoneNumber);
        await notificarConsultaGeneral(
          phoneNumber,
          '📅 Solicitud de Nuevo Turno (Coordinar día y horario)',
          'ROMINA'
        );

        return `📅 *Solicitar Nuevo Turno*\n\n` +
          `Ya le avisamos a la abogada que necesitás coordinar un turno. Se comunicará con vos a la brevedad dentro de nuestro horario de atención (Lunes a Viernes de 09:00 a 18:00 hs) para darte día y horario.\n\n` +
          `_(Si todavía no completaste la ficha previa de tu caso, escribí *MENU* y elegí la opción *1* para enviarnos los datos)._`;
      }

      if (normalizedText === 'b' || normalizedText.includes('cancelar')) {
        setConversationState(phoneNumber, 'ESPERANDO_NOMBRE_CANCELACION');
        return `❌ *Cancelar Turno*\n\n` +
          `Por favor, escribinos tu *nombre y apellido completo* con el que registraste el turno.\n\n` +
          `_(Escribí *MENU* para volver al inicio)._`;
      }

      return `⚠️ Opción no válida.\n\n` +
        `Escribí *A* para solicitar un turno o *B* para cancelar (o *MENU* para volver al inicio).`;
    }

    // --------------------------------------------------------
    // ESTADO: ESPERANDO_NOMBRE_CANCELACION
    // --------------------------------------------------------
    case 'ESPERANDO_NOMBRE_CANCELACION': {
      const nombre = incomingText.trim();
      if (nombre.length < 2) {
        return `⚠️ Por favor, escribí tu nombre y apellido completo.\n\n_(O escribí *MENU* para volver atrás)._`;
      }

      try {
        await sendCancellationEmail(phoneNumber, capitalizar(nombre));
      } catch (error) {
        console.error(`⚠️ Error al enviar mail de cancelación para ${phoneNumber}:`, error);
      }

      resetConversation(phoneNumber);
      return `✅ *Solicitud Recibida*\n\n` +
        `Notificamos al estudio sobre la cancelación del turno a nombre de *${capitalizar(nombre)}* para liberar la agenda.\n\n` +
        `¡Muchas gracias por avisar! Escribí *MENU* si necesitás otra gestión.`;
    }

    // --------------------------------------------------------
    // ESTADO: POST_TALLY (Respuesta tras enviar formulario)
    // --------------------------------------------------------
    case 'POST_TALLY': {
      const afirmaciones = ['si', 'sí', 's', 'quiero', 'otra', 'otra consulta', 'dale', 'ok'];
      const negaciones = ['no', 'n', 'nada', 'eso es todo', 'listo', 'gracias', 'muchas gracias', 'no gracias'];

      if (afirmaciones.includes(normalizedText)) {
        resetConversation(phoneNumber);
        const avisoHorario = esFueraDeHorario();
        setConversationState(phoneNumber, 'MENU', { warnedOutOfHours: avisoHorario });
        return mensajeMenuPrincipal(avisoHorario);
      }

      if (negaciones.includes(normalizedText)) {
        resetConversation(phoneNumber);
        return `🙏 *¡Muchas gracias por comunicarte con Estudio Jurídico Escobar & Asociados!*\n\n` +
          `La abogada ya recibió toda tu información y se va a contactar con vos a la brevedad dentro de nuestro horario de atención (Lunes a Viernes de 09:00 a 18:00 hs).\n\n` +
          `_(Si en otro momento necesitás hacer una nueva gestión, escribinos *MENU*)._`;
      }

      return `Por favor, respondé *SÍ* (o escribí *MENU*) si querés hacer otra consulta, o *NO* para finalizar.`;
    }

    // --------------------------------------------------------
    // ESTADO: MENU (default)
    // --------------------------------------------------------
    case 'MENU':
    default: {
      return await manejarOpcionMenu(phoneNumber, normalizedText, tempData);
    }
  }
}

// ============================================================
// OPCIONES DEL MENÚ PRINCIPAL
// ============================================================
async function manejarOpcionMenu(phoneNumber, normalizedText, tempData) {
  switch (normalizedText) {
    case '1':
    case 'consulta':
    case 'consultas':
    case 'iniciar consulta':
      setConversationState(phoneNumber, 'ESPERANDO_TIPO_CONSULTA');
      return `📋 *Seleccioná la materia de tu consulta:*\n\n` +
        `1️⃣ *Familia* (Divorcio, Alimentos, Régimen de Comunicación)\n` +
        `2️⃣ *Laboral* (Despidos y Accidentes de Trabajo / ART)\n` +
        `3️⃣ *Derecho Penal*\n` +
        `4️⃣ *Accidentes de Tránsito*\n` +
        `5️⃣ *Jubilaciones y Pensiones*\n` +
        `6️⃣ *Sucesiones*\n\n` +
        `Respondé con el *número* de la opción (del 1 al 6) para continuar.\n` +
        `_(O escribí *MENU* para volver atrás)._`;

    case '2':
    case 'turno':
    case 'turnos':
    case 'agendar':
      setConversationState(phoneNumber, 'SUBMENU_TURNOS');
      return `📅 *Gestión de Turnos*\n\n` +
        `🅰️ *Solicitar Nuevo Turno*\n` +
        `🅱️ *Cancelar Turno Existente*\n\n` +
        `Respondé con la letra *A* o *B* (o escribí *MENU* para volver al inicio).`;

    case '3':
    case 'abogado':
    case 'abogada':
    case 'hablar con un abogado':
      setConversationState(phoneNumber, 'SUBMENU_ABOGADO');
      return `👩‍⚖️ *Hablar con una Abogada*\n\n` +
        `Seleccioná el área de tu consulta para derivarte con la profesional correspondiente:\n\n` +
        `🅰️ *Abogado/a Laboral, Familia o Sucesiones* _(Dra. Romina)_\n` +
        `🅱️ *Abogado/a Penal, Accidentes de Tránsito o Jubilaciones* _(Dra. Flavia)_\n\n` +
        `Respondé con la letra *A* o *B* _(o escribí *MENU* para volver atrás)_`;

    case '4':
    case 'horarios':
    case 'ubicacion':
    case 'ubicación':
    case 'horarios y ubicacion':
      return `📍 *Horarios y Ubicación - Estudio Jurídico Escobar & Asociados*\n\n` +
        `🕒 *Atención:* Lunes a Viernes de 09:00 a 18:00 hs.\n` +
        `🏢 *Dirección:* ${DIRECCION_ESTUDIO}\n` +
        (LINK_GOOGLE_MAPS ? `🗺️ *Google Maps:* ${LINK_GOOGLE_MAPS}\n` : '') +
        `\nEscribí *MENU* para volver al inicio.`;

    case '5':
    case 'estado':
    case 'tramite':
    case 'trámite':
    case 'estado de tramite':
    case 'estado de trámite':
      setConversationState(phoneNumber, 'SUBMENU_ESTADO_TRAMITE');
      return `📂 *Consultar Estado de Trámite*\n\n` +
        `Seleccioná el área de tu expediente:\n\n` +
        `1️⃣ *Laboral*\n` +
        `2️⃣ *Familia*\n` +
        `3️⃣ *Penal*\n` +
        `4️⃣ *Jubilaciones*\n` +
        `5️⃣ *Accidentes*\n\n` +
        `Respondé con el *número* (del 1 al 5) _(o escribí *MENU* para volver atrás)_`;

    default: {
      const avisoHorario = esFueraDeHorario() && !tempData?.warnedOutOfHours;
      if (avisoHorario) {
        setConversationState(phoneNumber, 'MENU', { warnedOutOfHours: true });
      }
      return mensajeMenuPrincipal(avisoHorario);
    }
  }
}

// ============================================================
// HELPERS
// ============================================================
function respuestaConFormulario(emoji, tituloTramite, linkTally, esSinCargo = false, textoIntro = null) {
  const lineaCosto = esSinCargo ? `✅ *Primera evaluación sin cargo.*\n\n` : `\n`;
  const bajada = textoIntro || `Completá este breve formulario confidencial para que la abogada analice tu caso antes de contactarte:`;

  return `${emoji} *Ficha de Admisión: ${tituloTramite}*\n` +
    lineaCosto +
    `${bajada}\n` +
    `👉 ${linkTally}\n\n` +
    `_(Una vez enviado, nos llega automáticamente y te escribimos a la brevedad. Escribí *MENU* si necesitás volver al inicio)._`;
}

async function notificarConsultaGeneral(phoneNumber, detalle, abogada = 'ROMINA', nombreCliente = null) {
  try {
    // 1. Pasa el chat a 'open' en Chatwoot (pausa el bot) y obtiene el link directo
    const chatwootLink = await handoffToHumanInChatwoot(phoneNumber, detalle);

    // 2. Toma el WhatsApp de Flavia (+54 9 11 4928-4939) o Romina (+54 9 11 3210-9923)
    const targetPhone =
      abogada === 'FLAVIA' ? TELEFONOS_ABOGADAS.FLAVIA : TELEFONOS_ABOGADAS.ROMINA;

    if (!targetPhone) return;

    const cleanClientPhone = phoneNumber.replace(/\D/g, '');
    let alerta =
      `🚨 *NUEVA DERIVACIÓN DEL BOT*\n\n` +
      `• *Derivado a:* Dra. ${abogada === 'FLAVIA' ? 'Flavia' : 'Romina'}\n`;

    if (nombreCliente) {
      alerta += `• *Nombre y Apellido:* ${nombreCliente}\n`;
    }

    alerta +=
      `• *Teléfono:* +${cleanClientPhone}\n` +
      `• *Motivo:* ${detalle}\n` +
      `• *WhatsApp directo:* https://wa.me/${cleanClientPhone}\n`;

    if (chatwootLink) {
      alerta += `• *Abrir en Chatwoot:* ${chatwootLink}\n`;
    }

    await sendWhatsAppMessage(targetPhone, alerta);
  } catch (error) {
    console.error('⚠️ Error al notificar al estudio por WhatsApp:', error);
  }
}

function mensajeMenuPrincipal(mostrarAvisoFueraHorario = false) {
  let mensaje = '';

  if (mostrarAvisoFueraHorario) {
    mensaje += `🌙 *Atención fuera de horario comercial*\n` +
      `Nuestro horario presencial/telefónico es de Lunes a Viernes de 09:00 a 18:00 hs. Podés completar tu ficha ahora mismo y la abogada la evaluará a primera hora del próximo día hábil.\n` +
      `-----------------------------------------\n\n`;
  }

  mensaje += `👋 ¡Hola! Bienvenido/a al *Estudio Jurídico Escobar & Asociados*. ⚖️\n\n` +
    `Por favor, respondé con el *número* de la opción deseada:\n\n` +
    `1️⃣ *Iniciar Consulta*\n` +
    `2️⃣ *Solicitar / Cancelar Turno*\n` +
    `3️⃣ *Hablar con un Abogado*\n` +
    `4️⃣ *Horarios y Ubicación*\n` +
    `5️⃣ *Consultar Estado de Trámite*`;

  return mensaje;
}

function capitalizar(texto) {
  if (!texto) return '';
  return texto
    .split(' ')
    .map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join(' ');
}

function esFueraDeHorario() {
  const argTimeStr = new Date().toLocaleString('en-US', { timeZone: 'America/Buenos_Aires' });
  const argDate = new Date(argTimeStr);
  const day = argDate.getDay(); // 0 = Dom, 6 = Sáb
  const hour = argDate.getHours();
  return day === 0 || day === 6 || hour < 9 || hour >= 18;
}