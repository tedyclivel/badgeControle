import { expect, it } from "vitest";
import { indicateurs } from "./indicateurs";
import type { Donnees } from "./depot";

it("compte chaque élève une fois selon le jour local et limite les résultats à la classe", () => {
  const passage = {
    id: "p1",
    student_id: "a",
    checkpoint_id: "p",
    effective_time: "2026-11-27T23:15:00Z",
    server_received_at: "2026-11-27T23:16:00Z",
    validation_status: "ACCEPTED",
    clock_status: "TRUSTED",
    sync_status: "PROCESSED",
    local_time:"2026-11-27T23:15:00Z",
    control_mode:'QR',
    device_id:'terminal',
    agent_id:'agent',
  };
  const d: Donnees = {
    ecole: { name: "Test", timezone: "Africa/Douala",visual_control_required:true,daily_message_limit:3 },
    classes: [],
    messagesEnAttente: 0,
    eleves: ["a", "b"].map((id) => ({
      id,
      class_id: id,
      full_name: id,
      active: true,
      school_reference:null,
    })),
    trajets: [],
    fenetres: [],
    exceptions: [],
    badges: [],
    passages: [passage, passage, { ...passage, student_id: "b" }],
    points: [],
    anomalies: [],
    syntheses: [],
  };
  const v = indicateurs(d, "a", 7, new Date("2026-11-28T02:00:00Z"));
  expect(v.inscrits).toBe(1);
  expect(v.presents).toBe(1);
  expect(v.passagesValidesAujourdhui).toBe(2);
  expect(v.manquantsAujourdhui).toBe(0);
  expect(v.jourCourant).toBe('2026-11-28');
  expect(v.passages).toHaveLength(2);
  expect(v.courbe.at(-1)).toEqual({ date: "2026-11-28", valeur: 1 });
});

it("ne présente jamais une synthèse historique comme celle du jour et respecte la classe", () => {
  const synthese = (class_id: string, day: string, created_at = day + "T07:00:00Z") => ({
    class_id, day, created_at, text: class_id + day, source: "TEMPLATE", fallback_reason: null,
  });
  const d: Donnees = {
    ecole: { name: "Test", timezone: "Africa/Douala", visual_control_required: true, daily_message_limit: 3 },
    classes: [], messagesEnAttente: 0, eleves: [], trajets: [], fenetres: [],
    exceptions: [], badges: [], passages: [], points: [], anomalies: [],
    syntheses: [synthese("a", "2026-11-27"), synthese("b", "2026-11-28"), synthese("a", "2026-11-28"), synthese("a", "2026-11-28", "2026-11-28T08:00:00Z")],
  };
  const maintenant = new Date("2026-11-28T09:00:00Z");
  expect(indicateurs(d, "a", 30, maintenant).synthesesDuJour).toEqual([d.syntheses[3], d.syntheses[2]]);
  expect(indicateurs(d, "", 30, maintenant).synthesesDuJour).toHaveLength(3);
  expect(indicateurs(d, "c", 30, maintenant).synthesesDuJour).toEqual([]);
});
