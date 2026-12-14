import { Router } from 'express';
import { sendWhatsAppMessage } from '../services/whatsapp.service.js';

const router = Router();

// POST /webhook/chatwoot
router.post('/', async (req, res) => {
  res.status(200).send('OK');

  try {
    const event = req.body;

    // Solo enviamos a WhatsApp mensajes salientes escritos por un agente humano (no notas privadas)
    if (
      event.event === 'message_created' &&
      event.message_type === 'outgoing' &&
      event.private === false &&
      event.sender?.type === 'user'
    ) {
      const content = event.content?.trim();
      const rawPhone =
        event.conversation?.meta?.sender?.phone_number ||
        event.conversation?.meta?.sender?.identifier;

      if (!content || !rawPhone) return;

      const cleanPhone = rawPhone.replace(/\D/g, '');
      console.log(`📤 Respuesta humana desde Chatwoot hacia ${cleanPhone}: "${content}"`);

      await sendWhatsAppMessage(cleanPhone, content);
    }
  } catch (error) {
    console.error('❌ Error procesando webhook de Chatwoot:', error.message);
  }
});

export default router;