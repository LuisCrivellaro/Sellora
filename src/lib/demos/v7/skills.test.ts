import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Skills do V7: a pasta canônica é `.agents/skills/`; `.claude/skills/` é um espelho idêntico. */
const root = path.resolve(__dirname, "../../../..");
const V7_SKILLS = ["template-hunter", "component-hunter", "template-builder", "creative-director", "demo-quality-auditor"];

describe("skills do V7", () => {
  for (const skill of V7_SKILLS) {
    it(`${skill}: frontmatter válido e espelho idêntico`, async () => {
      const canonical = await readFile(path.join(root, ".agents/skills", skill, "SKILL.md"), "utf8");
      const mirror = await readFile(path.join(root, ".claude/skills", skill, "SKILL.md"), "utf8");
      expect(mirror).toBe(canonical);
      const front = canonical.match(/^---\nname: ([a-z-]+)\ndescription: (.+)\n---\n/);
      expect(front?.[1]).toBe(skill);
      expect(front![2].length).toBeGreaterThan(80);
      expect(front![2].length).toBeLessThan(1024);
    });
  }
});
