export interface Notification {
  readonly message_id: string;
  readonly recipient_id: string;
  readonly claim_id: string;
  readonly message_text: string;
}
export interface FournisseurNotification {
  envoyer(message: { readonly idempotence: string; readonly destinataire: string; readonly texte: string }): Promise<void>;
}
export class FournisseurSimule implements FournisseurNotification {
  envoyer(_message: { readonly idempotence: string; readonly destinataire: string; readonly texte: string }): Promise<void> {
    // Aucun SMS, email ou appel externe.
    return Promise.resolve();
  }
}
export interface DepotNotifications {
  reserver(limite: number): Promise<readonly Notification[]>;
  terminer(message: Notification, succes: boolean): Promise<boolean>;
}
export async function traiterNotifications(depot: DepotNotifications, fournisseur: FournisseurNotification, limite: number) {
  const messages = await depot.reserver(limite);
  let simules = 0, echecs = 0, sansAcquittement = 0;
  for (const message of messages) {
    let succes = false;
    try {
      await fournisseur.envoyer({idempotence: message.message_id, destinataire: message.recipient_id, texte: message.message_text});
      succes = true;
    } catch { /* échec tracé, aucune donnée personnelle journalisée */ }
    try {
      if (!await depot.terminer(message, succes)) sansAcquittement++;
      else if (succes) simules++;
      else echecs++;
    } catch { sansAcquittement++; }
  }
  return {traites:messages.length,simules,echecs,sansAcquittement};
}
