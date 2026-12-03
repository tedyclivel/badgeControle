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
    passages: [passage, { ...passage, id: "p2" }, { ...passage, id: "p3", student_id: "b" }],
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
  const douteux = { ...passage, id: "p4", clock_status: "UNRELIABLE" };
  const avecDoute = indicateurs({ ...d, passages: [...d.passages, douteux] }, 'a', 1, new Date('2026-11-28T02:00:00Z'));
  expect(avecDoute.passages).toHaveLength(3);
  expect(avecDoute.passagesValidesAujourdhui).toBe(2);
  expect(avecDoute.presents).toBe(1);
});
