import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

export function borneHistorique(maintenant = new Date()) {
  return new Date(maintenant.getTime() - 32 * 86400000).toISOString().slice(0, 10);
}

export async function lireDashboard(db: SupabaseClient, ecole: string) {
  const borne = borneHistorique();
  async function lire<T>(
    table: string,
    schema: z.ZodType<T>,
    colonnes: string,
    date?: string,
  ) {
    const lignes: T[] = [];
    for (let debut = 0; ; debut += 500) {
      let requete = db
        .from(table)
        .select(colonnes)
        .eq("school_id", ecole)
        .order("id");
      if (date)
        requete = requete.gte(
          date,
          borne,
        );
      const { data, error } = await requete.range(debut, debut + 499);
      if (error) throw error;
      lignes.push(...schema.array().parse(data));
      if (data.length < 500) return lignes;
    }
  }
  const s = z.string();
  const libelle = z.object({ id: s, name: s });
  const [
    ec,
    classes,
    eleves,
    badges,
    passages,
    anomalies,
    points,
    syntheses,
    trajets,
    fenetres,
    exceptions,
    messages,
  ] = await Promise.all([
    db
      .from("schools")
      .select("name,timezone,visual_control_required,daily_message_limit")
      .eq("id", ecole)
      .single()
      .throwOnError(),
    lire("classes", libelle, "id,name"),
    lire(
      "students",
      z.object({ id: s, full_name: s, class_id: s, active: z.boolean(), school_reference:s.nullable() }),
      "id,full_name,class_id,active,school_reference",
    ),
    lire("badges", z.object({ id: s, student_id: s, status: s }), "id,student_id,status"),
    lire(
      "passages",
      z.object({
        id: s,
        student_id: s,
        checkpoint_id: s,
        effective_time: s.nullable(),
        server_received_at: s,
        validation_status: s,
        clock_status: s,
        sync_status: s,
        local_time:s,
        control_mode:s,
        device_id:s,
        agent_id:s,
      }),
      "id,student_id,checkpoint_id,effective_time,server_received_at,validation_status,clock_status,sync_status,local_time,control_mode,device_id,agent_id",
      "server_received_at",
    ),
    lire(
      "anomalies",
      z.object({
        id: s,
        student_id: s,
        passage_id: s.nullable(),
        time_window_id: s.nullable(),
        type: s,
        status: s,
        day: s,
        detected_at: s,
        resolved_at: s.nullable(),
      }),
      "id,student_id,passage_id,time_window_id,type,status,day,detected_at,resolved_at",
      "day",
    ),
    lire("checkpoints", z.object({ id: s, label: s, type: s }), "id,label,type"),
    lire(
      "daily_summaries",
      z.object({
        id: s,
        class_id: s,
        day: s,
        created_at: s,
        text: s,
        source: s,
        fallback_reason: s.nullable(),
      }),
      "id,class_id,day,created_at,text,source,fallback_reason",
      "day",
    ),
    lire(
      "itineraries",
      z.object({
        id: s,
        student_id: s,
        active: z.boolean(),
        valid_from: s,
        valid_until: s.nullable(),
        recorded_from: s,
        recorded_until: s.nullable(),
      }),
      "id,student_id,active,valid_from,valid_until,recorded_from,recorded_until",
    ),
    lire(
      "time_windows",
      z.object({
        id: s,
        itinerary_id: s,
        checkpoint_id: s,
        starts_at: s,
        position:z.number(),
        weekdays: z.number().array(),
        ends_at: s,
      }),
      "id,itinerary_id,checkpoint_id,starts_at,weekdays,ends_at,position",
    ),
    lire(
      "schedule_exceptions",
      z.object({ student_id: s.nullable(), day: s, type:s, reason:s.nullable() }),
      "student_id,day,type,reason",
      "day",
    ),
    db
      .from("outgoing_messages")
      .select("id", { count: "exact", head: true })
      .eq("school_id", ecole)
      .eq("status", "PENDING")
      .throwOnError(),
  ]);
  return {
    ecole: z.object({ name: s, timezone: s,visual_control_required:z.boolean(),daily_message_limit:z.number() }).parse(ec.data),
    messagesEnAttente: messages.count ?? 0,
    classes,
    eleves,
    badges,
    passages,
    anomalies,
    points,
    syntheses,
    trajets,
    fenetres,
    exceptions,
  };
}
export type Donnees = Awaited<ReturnType<typeof lireDashboard>>;
