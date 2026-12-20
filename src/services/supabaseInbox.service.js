import { supabase } from '../config/supabase.js';

const empresaCache = new Map();

function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');

  // Meta uses 549... for Argentine mobile numbers, while some clients/conversation
  // records use 54...; storing one format prevents duplicate conversations.
  if (/^549(?:11|2[0-9]|3[0-9])/.test(digits)) {
    return digits.replace(/^549/, '54');
  }

  return digits;
}

export async function resolveEmpresaId(phoneNumberId) {
  const envPhoneNumberId = process.env.WHATSAPP_PHONE_ID;
  const resolvedPhoneNumberId = phoneNumberId || envPhoneNumberId;

  if (!resolvedPhoneNumberId) {
    return process.env.SUPABASE_EMPRESA_ID || null;
  }

  if (empresaCache.has(resolvedPhoneNumberId)) {
    return empresaCache.get(resolvedPhoneNumberId);
  }

  const { data, error } = await supabase
    .from('whatsapp_canales')
    .select('empresa_id')
    .eq('phone_number_id', resolvedPhoneNumberId)
    .eq('active', true)
    .maybeSingle();

  if (error) throw error;

  const empresaId = data?.empresa_id || process.env.SUPABASE_EMPRESA_ID || null;
  if (empresaId) empresaCache.set(resolvedPhoneNumberId, empresaId);
  return empresaId;
}

async function upsertContact({ empresaId, phoneNumber, name }) {
  const payload = {
    empresa_id: empresaId,
    phone_number: phoneNumber,
    name: name || phoneNumber,
  };

  const { data, error } = await supabase
    .from('contactos')
    .upsert(payload, { onConflict: 'empresa_id,phone_number' })
    .select('id')
    .single();

  if (error) throw error;
  return data.id;
}

async function getConversation({ empresaId, contactId, phoneNumber }) {
  const { data, error } = await supabase
    .from('conversaciones')
    .select('id,unread_count')
    .eq('empresa_id', empresaId)
    .eq('phone_number', phoneNumber)
    .eq('contact_id', contactId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

async function ensureConversation({ empresaId, contactId, phoneNumber, name, preview, timestamp, incoming }) {
  let conversation = await getConversation({ empresaId, contactId, phoneNumber });

  if (!conversation) {
    const { data, error } = await supabase
      .from('conversaciones')
      .insert({
        empresa_id: empresaId,
        contact_id: contactId,
        contact_name: name || phoneNumber,
        phone_number: phoneNumber,
        status: 'bot_active',
        last_message_preview: preview,
        last_message_at: timestamp,
        unread_count: incoming ? 1 : 0,
      })
      .select('id,unread_count')
      .single();

    if (error) throw error;
    conversation = data;
  } else {
    const unreadCount = incoming
      ? (Number(conversation.unread_count) || 0) + 1
      : Number(conversation.unread_count) || 0;

    const { error } = await supabase
      .from('conversaciones')
      .update({
        last_message_preview: preview,
        last_message_at: timestamp,
        unread_count: unreadCount,
      })
      .eq('id', conversation.id);

    if (error) throw error;
  }

  return conversation;
}

export async function recordInboxMessage({
  phoneNumber,
  name = null,
  content,
  direction,
  timestamp = new Date().toISOString(),
  waMessageId = null,
  phoneNumberId = null,
}) {
  if (!phoneNumber || !content) return null;
  phoneNumber = normalizePhone(phoneNumber);

  const empresaId = await resolveEmpresaId(phoneNumberId);
  if (!empresaId) {
    console.warn('⚠️ Supabase: no se pudo determinar empresa_id para registrar el mensaje');
    return null;
  }

  const contactId = await upsertContact({ empresaId, phoneNumber, name });
  const conversation = await ensureConversation({
    empresaId,
    contactId,
    phoneNumber,
    name,
    preview: content,
    timestamp,
    incoming: direction === 'incoming',
  });

  const { error } = await supabase
    .from('mensajes')
    .insert({
      empresa_id: empresaId,
      conversation_id: conversation.id,
      sender_type: direction === 'incoming' ? 'client' : 'bot',
      sender_name: direction === 'incoming' ? (name || phoneNumber) : 'Asistente automático',
      content,
      timestamp,
    });

  if (error) throw error;
  return conversation.id;
}
