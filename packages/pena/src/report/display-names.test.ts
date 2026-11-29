import { describe, expect, it } from "vitest";
import {
  CATEGORY_ORDER,
  categoryOf,
  categoryTitle,
  dimensionLabel,
  sectionLabel,
  valueLabel,
} from "./display-names.js";

describe("categories", () => {
  it("maps dimension prefixes to categories", () => {
    expect(categoryOf("term.sign-in")).toBe("terminology");
    expect(categoryOf("term.sign-in.verb")).toBe("terminology");
    expect(categoryOf("phrasing.purpose-clause")).toBe("phrasing");
    expect(categoryOf("heading.case.h1")).toBe("headings");
    expect(categoryOf("procedure.numbering")).toBe("procedures");
    expect(categoryOf("admonition.syntax")).toBe("notes");
    expect(categoryOf("code.lang-name.shell")).toBe("code");
    expect(categoryOf("ui.format")).toBe("ui");
    expect(categoryOf("shape.intro")).toBe("shape");
    expect(categoryOf("mystery.thing")).toBe("other");
    expect(categoryOf("term")).toBe("other");
  });

  it("lists categories in report order with titles", () => {
    expect(CATEGORY_ORDER.map(categoryTitle)).toEqual([
      "Terminology",
      "Phrasing",
      "Headings",
      "Procedures",
      "Notes and warnings",
      "Code blocks",
      "UI labels",
      "Page shape",
      "Other",
    ]);
  });
});

describe("dimensionLabel", () => {
  it("names known dimensions", () => {
    expect(dimensionLabel("heading.case.h1")).toBe("Page title case");
    expect(dimensionLabel("shape.heading-skip")).toBe("Heading level jumps");
  });

  it("labels term groups and roles", () => {
    expect(dimensionLabel("term.sign-in")).toBe("Sign in");
    expect(dimensionLabel("term.sign-in.verb")).toBe("Sign in (verb)");
    expect(dimensionLabel("term.sign-in.noun")).toBe("Sign in (noun)");
  });

  it("labels code language groups", () => {
    expect(dimensionLabel("code.lang-name.shell")).toBe(
      "Language name for shell",
    );
  });

  it("escapes unknown dimensions and group names", () => {
    expect(dimensionLabel("x.<b>")).toBe("x.\\<b\\>");
    expect(dimensionLabel("term.a|b")).toBe("A\\|b");
    expect(dimensionLabel("code.lang-name.a|b")).toBe(
      "Language name for a\\|b",
    );
    expect(dimensionLabel("__proto__")).toBe("\\_\\_proto\\_\\_");
  });
});

describe("valueLabel", () => {
  it("names known values", () => {
    expect(valueLabel("heading.case.h1", "title")).toBe("Title case");
    expect(valueLabel("procedure.numbering", "all-ones")).toBe(
      "All ones (`1. 1. 1.`)",
    );
    expect(valueLabel("admonition.syntax", "github-alert")).toBe(
      "GitHub alert (`> [!NOTE]`)",
    );
    expect(valueLabel("code.fence", "backticks")).toBe(
      "Backticks (```` ``` ````)",
    );
    expect(valueLabel("ui.format", "hugo-shortcode")).toBe("Hugo ui shortcode");
  });

  it("escapes values of term and language dimensions", () => {
    expect(valueLabel("term.sign-in", "log in")).toBe("log in");
    expect(valueLabel("term.sign-in.verb", "[x](y)")).toBe("\\[x\\]\\(y\\)");
    expect(valueLabel("code.lang-name.shell", "<script>")).toBe("\\<script\\>");
  });

  it("shows an unknown value of a known dimension, escaped", () => {
    expect(valueLabel("heading.case.h1", "ALL|CAPS")).toBe("ALL\\|CAPS");
  });

  it("is safe with prototype names", () => {
    expect(valueLabel("__proto__", "constructor")).toBe("constructor");
    expect(valueLabel("heading.case.h1", "__proto__")).toBe(
      "\\_\\_proto\\_\\_",
    );
    expect(valueLabel("constructor", "toString")).toBe("toString");
  });
});

describe("sectionLabel", () => {
  it("names the Hugo heading keys", () => {
    expect(sectionLabel("whatsnext")).toBe("What's next");
    expect(sectionLabel("prerequisites")).toBe("Prerequisites");
    expect(sectionLabel("seealso")).toBe("See also");
    expect(sectionLabel("synopsis")).toBe("Synopsis");
    expect(sectionLabel("options")).toBe("Options");
    expect(sectionLabel("cleanup")).toBe("Clean up");
    expect(sectionLabel("objectives")).toBe("Objectives");
    expect(sectionLabel("beforeyoubegin")).toBe("Before you begin");
  });

  it("upper-cases the first letter of other names and escapes them", () => {
    expect(sectionLabel("troubleshooting")).toBe("Troubleshooting");
    expect(sectionLabel("api keys")).toBe("Api keys");
    expect(sectionLabel("a|b")).toBe("A\\|b");
    expect(sectionLabel("\u00e9tapes")).toBe("\u00c9tapes");
    expect(sectionLabel("__proto__")).toBe("\\_\\_proto\\_\\_");
    expect(sectionLabel("")).toBe("");
  });
});
