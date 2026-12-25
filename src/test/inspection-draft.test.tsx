import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { parseData, type Inspection } from "@/lib/inspections";

const rpc = vi.fn();
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
const { useDraft } = await import("@/components/inspections/use-inspection");
const inspection = { id: "i", revision: 3, data: parseData({}) } as Inspection;

beforeEach(() => {
  rpc.mockReset();
  rpc.mockImplementation((_n: string, a: { p_revision: number }) =>
    Promise.resolve({ data: a.p_revision + 1, error: null }),
  );
});

it("enregistre encore après un appel sans modification en attente", async () => {
  const { result } = renderHook(() => useDraft(inspection));
  await act(async () => expect(await result.current.flush()).toBe(true));
  expect(rpc).not.toHaveBeenCalled();
  act(() => result.current.change({ notes: "Ajout" }));
  await act(async () => expect(await result.current.flush()).toBe(true));
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc.mock.calls[0]![1]).toMatchObject({ p_revision: 3, p_data: { notes: "Ajout" } });
  expect(result.current.revision.current).toBe(4);
  expect(result.current.state).toBe("saved");
});

it("une saisie pendant l’enregistrement part dans l’enregistrement suivant, sans conflit", async () => {
  const { result } = renderHook(() => useDraft(inspection));
  act(() => result.current.change({ notes: "A" }));
  await act(async () => {
    const first = result.current.flush();
    result.current.change({ notes: "AB" });
    await Promise.all([first, result.current.flush()]);
  });
  expect(rpc.mock.lastCall![1]).toMatchObject({ p_data: { notes: "AB" } });
  expect(rpc.mock.calls.map((c) => c[1].p_revision)).toEqual(rpc.mock.calls.map((_, i) => 3 + i));
});

it("fiche modifiée ailleurs : signale le conflit et n’écrase rien", async () => {
  rpc.mockResolvedValue({
    data: null,
    error: { message: "Cette fiche a été modifiée sur un autre appareil. Rechargez-la." },
  });
  const { result } = renderHook(() => useDraft(inspection));
  act(() => result.current.change({ notes: "A" }));
  await act(async () => expect(await result.current.flush()).toBe(false));
  await act(async () => expect(await result.current.flush()).toBe(false));
  expect(result.current.state).toBe("conflict");
  expect(rpc).toHaveBeenCalledTimes(1);
});
