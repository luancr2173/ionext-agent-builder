import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

it("a verificação ignora falhas de antes da construção", async () => {
  const { smokeResult } = await import("./client");
  const old = [{ id: "29048", status: "error" }, { id: "29045", status: "success" }];
  expect(smokeResult(old, 29048)).toBeNull();
  expect(smokeResult([{ id: "29051", status: "running" }, ...old], 29048)).toBeNull();
  expect(smokeResult([{ id: "29051", status: "success" }, ...old], 29048)?.id).toBe("29051");
  expect(smokeResult([{ id: "29051", status: "error" }, ...old], 29048)?.status).toBe("error");
  expect(smokeResult([{ id: "9", status: "success" }], 0)?.id).toBe("9");
});
