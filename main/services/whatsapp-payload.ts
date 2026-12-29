import type { WASocket as BaileysSocket } from '@whiskeysockets/baileys';

export interface WhatsAppDocumentAttachment {
  buffer: Buffer;
  mimetype: string;
  fileName: string;
}

export function buildWhatsAppOutgoingContent(text: string, document?: WhatsAppDocumentAttachment) {
  if (document) {
    return {
      document: document.buffer,
      mimetype: document.mimetype,
      fileName: document.fileName,
      caption: text,
    };
  }
  return { text };
}

export function sendWhatsAppPayload(
  socket: BaileysSocket,
  jid: string,
  text: string,
  document: WhatsAppDocumentAttachment | undefined,
  onExternalId: (extId: string) => void,
) {
  return Promise.resolve(
    socket.sendMessage(jid, buildWhatsAppOutgoingContent(text, document)),
  ).then((res) => {
    const extId = res?.key?.id ?? null;
    if (extId) {
      try {
        onExternalId(extId);
      } catch {}
    }
    return res;
  });
}
