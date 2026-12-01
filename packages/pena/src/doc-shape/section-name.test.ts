import { describe, expect, it } from "vitest";
import { prepareDoc } from "../prepare/prepare-doc.js";
import { HUGO_HEADING_LABELS } from "./hugo-heading-labels.js";
import { sectionName } from "./section-name.js";

function names(text: string): (string | undefined)[] {
  const doc = prepareDoc(text, "markdown");
  if (doc.kind !== "prepared") {
    throw new Error("skipped");
  }
  return doc.blocks
    .filter((b) => b.node.type === "heading")
    .map((b) => sectionName(b, doc.parsed.source));
}

describe("sectionName", () => {
  it("normalises case, spaces and one trailing colon", () => {
    expect(names("## Before   You Begin :\n")).toEqual(["before you begin"]);
  });

  it("reads a Hugo heading tag argument", () => {
    expect(names('## {{< heading "whatsnext" >}}\n')).toEqual(["what's next"]);
    expect(names('## {{%heading  "a b"%}}\n')).toEqual([
      '{{% heading "a b" %}}',
    ]);
  });

  it("falls back to masked text when the tag argument is too long", () => {
    const long = "x".repeat(101);
    expect(names(`## {{< heading "${long}" >}}\n`)).toEqual([undefined]);
  });

  it("does not take a mismatched tag as a heading tag", () => {
    expect(names('## {{< heading "a" %}}\n')).toEqual([undefined]);
  });

  it("returns undefined for a code-only heading", () => {
    expect(names("## `x`\n")).toEqual([undefined]);
  });

  it("gives a shortcode key and the written heading the same name", () => {
    expect(names('## {{% heading "cleanup" %}}\n')).toEqual(["clean up"]);
    expect(names('## {{< heading "cleanup" >}}\n')).toEqual(["clean up"]);
    expect(names("## Clean up\n")).toEqual(["clean up"]);
  });

  it.each([...HUGO_HEADING_LABELS])(
    "maps the known key %s to its label",
    (key, label) => {
      expect(names(`## {{% heading "${key}" %}}\n`)).toEqual([
        label.toLowerCase(),
      ]);
    },
  );

  it("has the ten known keys", () => {
    expect(HUGO_HEADING_LABELS.size).toBe(10);
  });

  it("maps parentoptions to its label", () => {
    expect(names('## {{% heading "parentoptions" %}}\n')).toEqual([
      "options inherited from parent commands",
    ]);
  });

  it("gives an unknown key as a percent-form shortcode", () => {
    expect(names('## {{% heading "envvars" %}}\n')).toEqual([
      '{{% heading "envvars" %}}',
    ]);
    expect(names('## {{< heading "envvars" >}}\n')).toEqual([
      '{{% heading "envvars" %}}',
    ]);
  });

  it("looks keys up exactly, case-sensitively", () => {
    expect(names('## {{% heading "Cleanup" %}}\n')).toEqual([
      '{{% heading "cleanup" %}}',
    ]);
  });

  it("keeps the unknown-key value within the length limit", () => {
    const key = "k".repeat(100);
    expect(names(`## {{% heading "${key}" %}}\n`)).toEqual([
      `{{% heading "${key}" %}}`,
    ]);
  });

  it("gives undefined for a key over 100 characters", () => {
    const key = "k".repeat(101);
    expect(names(`## {{% heading "${key}" %}}\n`)).toEqual([undefined]);
  });

  it("gives undefined for a heading with a placeholder and words", () => {
    expect(names("## Error: `code`\n")).toEqual([undefined]);
    expect(names('## {{< glossary_tooltip text="Pods" >}} overview\n')).toEqual(
      [undefined],
    );
    expect(names('## {{% heading "cleanup" %}} extra\n')).toEqual([undefined]);
  });

  it("never gives a written heading a value starting with {{", () => {
    const cases = [
      '## {{% heading "cleanup" %}} x\n',
      '## x {{% heading "cleanup" %}}\n',
      "## {{ heading }}\n",
      "## {{{{ a }}}}\n",
      '## {{% heading "a" %}}{{% heading "b" %}}\n',
      '## {{< heading "a" >}} {{< heading "b" >}}\n',
      '## \\{{% heading "a" %}}\n',
      "## {{ not a shortcode\n",
    ];
    for (const text of cases) {
      for (const name of names(text)) {
        expect(name?.startsWith("{{") ?? false).toBe(false);
      }
    }
  });

  it("gives undefined for a written heading that starts with {{", () => {
    expect(names('## \\{{% heading "a" %}}\n')).toEqual([undefined]);
    expect(names("## {{ not a shortcode\n")).toEqual([undefined]);
  });

  it("gives undefined for a heading with inline code, which is a placeholder", () => {
    expect(names("## Use `kubectl` here\n")).toEqual([undefined]);
    expect(names("## `code` only\n")).toEqual([undefined]);
  });
});
