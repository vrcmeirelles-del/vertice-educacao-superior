import { describe, expect, it } from "vitest";
import { diagnosticoInstitucional } from "../client/src/lib/novo-instrumento-diagnostico";

const request = (id: string, document_code: string, nsa_reason: string | null = null, not_applicable = false) =>
  ({ id, document_code, nsa_reason, not_applicable });
const file = (id: string, request_id: string, status: string, day = 1) =>
  ({ id, request_id, status, created_at: `2026-12-${String(day).padStart(2, "0")}T10:00:00Z` });

describe("diagnóstico documental institucional", () => {
  it("usa o objeto, o semestre e o acervo exatos; não conta arquivo órfão ou de curso", () => {
    const r = diagnosticoInstitucional(["E1.1", "E1.2", "E1.3"], "2026-2", [
      request("a", "NI26I:E1.1:2026-2"), request("b", "NI26I:E1.2:2026-1"),
      request("c", "NI26C:E1.3:2026-2"),
    ], [file("1", "a", "validado"), file("2", "b", "validado"), file("3", "c", "validado"), file("4", "outra", "validado")]);
    expect([...r.values()]).toEqual(["validado", "sem_envio", "sem_envio"]);
  });
  it("separa devolução, nova entrega e ausência sem herdar validação anterior", () => {
    const r = diagnosticoInstitucional(["E2.1", "E2.2", "E2.3"], "2026-2", [
      request("a", "NI26I:E2.1:2026-2"), request("b", "NI26I:E2.2:2026-2"), request("c", "NI26I:E2.3:2026-2"),
    ], [file("4", "a", "enviado", 10), file("3", "a", "validado", 9), file("2", "b", "devolvido")]);
    expect([...r.values()]).toEqual(["revisar", "ajustar", "sem_envio"]);
  });
  it("exige justificativa para NSA e não atribui validação a estados inesperados", () => {
    const r = diagnosticoInstitucional(["E3.1", "E3.2", "E3.3"], "2026-2", [
      request("a", "NI26I:E3.1:2026-2", "Justificativa registrada", true),
      request("b", "NI26I:E3.2:2026-2", " ", true), request("c", "NI26I:E3.3:2026-2"),
    ], [file("1", "c", "outro")]);
    expect([...r.values()]).toEqual(["nsa", "revisar", "revisar"]);
  });
});
