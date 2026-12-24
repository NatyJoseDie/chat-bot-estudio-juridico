import { supabase } from '../config/supabase.js';
import { resolveEmpresaId } from './supabaseInbox.service.js';
import { sendHandoffEmail } from './email.service.js';
import { sendWhatsAppMessage } from './whatsapp.service.js';

function normalizePhone(value) {
  return String(value || '').replace(/\D/g, '');
}

function minutesSince(value) {
  if (!value) return Number.POSITIVE_INFINITY;
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return Number.POSITIVE_INFINITY;
  return (Date.now() - timestamp) / 60000;
}

export async function processHandoff({
  phoneNumber,
  reason = 'Solicitud de hablar con un abogado',
  lastMessage = '',
  name = null,
  phoneNumberId = null,
}) {
  const cleanPhone = normalizePhone(phoneNumber);
  const empresaId = await resolveEmpresaId(phoneNumberId);
  if (!empresaId) {
    throw new Error('No se pudo determinar empresa_id para el handoff');
  }

  const { data: conversation, error: conversationError } = await supabase
    .from('conversaciones')
    .select('*')
    .eq('empresa_id', empresaId)
    .eq('phone_number', cleanPhone)
    .maybeSingle();

  if (conversationError) throw conversationError;
  if (!conversation) {
    throw new Error('No existe la conversación en Supabase para el handoff');
  }

  const tempData = conversation.temp_data && typeof conversation.temp_data === 'object'
    ? conversation.temp_data
    : {};
  const unreadCount = (Number(conversation.unread_count) || 0) + 1;
  const notifiedAt = new Date().toISOString();

  const { data: updatedConversation, error: updateError, count } = await supabase
    .from('conversaciones')
    .update({
      bot_active: false,
      status: 'unassigned',
      unread_count: unreadCount,
      temp_data: { ...tempData, handoff_reason: reason, handoff_notified_at: notifiedAt },
    })
    .eq('id', conversation.id)
    .select('id', { count: 'exact' });

  if (updateError) {
    console.error(
      `⚠️ Error actualizando la conversación ${conversation.id} al derivar el handoff:`,
      updateError.message
    );
    throw updateError;
  }

  if (count === 0 || !Array.isArray(updatedConversation) || updatedConversation.length === 0) {
    const noMatchError = new Error(
      `No se actualizó ninguna fila de conversaciones para el id ${conversation.id}`
    );
    console.error('⚠️', noMatchError.message);
    throw noMatchError;
  }

  const { error: activityError } = await supabase
    .from('registro_actividad')
    .insert({
      empresa_id: empresaId,
      conversation_id: conversation.id,
      tipo: 'handoff',
      descripcion: `Derivación a abogado: ${reason}`,
    });

  if (activityError) {
    console.error('⚠️ No se pudo registrar registro_actividad del handoff:', activityError.message);
  }

  let lastHandoffAt = tempData.handoff_notified_at || null;
  const { data: recentNotifications, error: recentError } = await supabase
    .from('notificaciones')
    .select('created_at')
    .eq('conversation_id', conversation.id)
    .eq('type', 'handoff')
    .order('created_at', { ascending: false })
    .limit(1);

  if (!recentError) {
    lastHandoffAt = recentNotifications?.[0]?.created_at || lastHandoffAt;
  }

  const { error: notificationError } = await supabase
    .from('notificaciones')
    .insert({
      empresa_id: empresaId,
      conversation_id: conversation.id,
      type: 'handoff',
      read: false,
    });

  if (notificationError) {
    console.error('⚠️ No se pudo crear la notificación interna de handoff:', notificationError.message);
  }

  const cooldownMinutes = Number.parseInt(process.env.HANDOFF_COOLDOWN_MINUTES || '10', 10);
  const shouldAlert = minutesSince(lastHandoffAt) >= cooldownMinutes;

  if (shouldAlert) {
    const summary = {
      conversationId: conversation.id,
      name: name || conversation.contact_name || conversation.name || cleanPhone,
      phone: cleanPhone,
      reason,
      lastMessage: lastMessage || conversation.last_message_preview || '',
      empresaId,
    };

    void Promise.resolve()
      .then(async () => {
        try {
          await sendHandoffEmail(summary);
        } catch (error) {
          console.error('⚠️ Error enviando email de handoff:', error.message);
        }

        const alertPhones = (process.env.HANDOFF_ALERT_PHONES || process.env.STUDIO_PHONE || '')
          .split(',')
          .map(phone => normalizePhone(phone))
          .filter(Boolean);

        const panelUrl = (process.env.PANEL_BASE_URL || '')
          .replace(/\/$/, '');
        const panelLink = panelUrl
          ? `${panelUrl}/conversaciones?id=${conversation.id}`
          : '';

        const alertText =
          `🚨 NUEVA DERIVACIÓN A ABOGADO\n` +
          `Nombre: ${summary.name}\n` +
          `Teléfono: +${summary.phone}\n` +
          `Motivo: ${summary.reason}\n` +
          `Último mensaje: ${summary.lastMessage || '(sin contenido)'}\n` +
          (panelLink ? `Abrir: ${panelLink}` : '');

        for (const alertPhone of alertPhones) {
          try {
            await sendWhatsAppMessage(alertPhone, alertText);
          } catch (error) {
            console.error(`⚠️ Error enviando WhatsApp de handoff a ${alertPhone}:`, error.message);
          }
        }
      })
      .catch(error => {
        console.error('⚠️ Error inesperado en alertas de handoff:', error.message);
      });
  }

  return { conversationId: conversation.id, shouldAlert };
}
