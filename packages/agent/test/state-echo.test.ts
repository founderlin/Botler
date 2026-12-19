import { expect, it } from "vitest";
import { LeakedStateEchoFilter } from "../src/session/leaked-state-echo.ts";

it("filters split state headers under both product names", () => {
  for (const name of ["Botler", "Pi Bot"]) {
    for (const label of ["runtime state", "生成的运行状态", "运行状态"]) {
      const filter = new LeakedStateEchoFilter();
      const message = "ok[" + name + " " + label + " #3]hidden";
      expect([...message].map((char) => filter.push(char)).join("") + filter.end()).toBe("ok");
    }
  }
});
