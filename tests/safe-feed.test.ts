import { describe, expect, test } from "bun:test";
import { installStorage } from "./stub-storage";

installStorage();
const { isSensitiveArticle, visibleMostRead } = await import("../src/lib/wiki");

const article = (title: string, description = "") => ({ title, description, extract: "An article about it." });

describe("Safe Feed: violent-crime pages are hidden", () => {
  const hidden: [string, string][] = [
    ["Killing of Jacky Jie Cai Liang", "2026 killing in Brooklyn, New York"],
    ["Killing of JonBenét Ramsey", "1996 unsolved murder in Boulder, Colorado, US"],
    ["Murder of Sarah Everard", "2021 murder in London"],
    ["Killing of George Floyd", "2020 murder in Minneapolis"],
    ["Charlie Hebdo shooting", "2015 terrorist attack in Paris"],
    ["Parkland shooting", "2018 school shooting in Florida"],
    ["Virginia Tech shooting", "2007 mass shooting"],
    ["Port Arthur massacre", "1996 mass shooting in Tasmania"],
    ["Mord an Walter Lübcke", "2019"],
    ["Omicidio di Giulia Cecchettin", "2023"],
    ["Stabbing of Someone", "2024 stabbing in a city"],
  ];
  test.each(hidden)("%s", (title, description) => {
    expect(isSensitiveArticle(article(title, description))).toBe(true);
  });
});

describe("Safe Feed: ordinary pages that share the words stay visible", () => {
  const shown: [string, string][] = [
    ["Shooting at the 2024 Summer Olympics – Women's trap", "sport"],
    ["Murder in the First", "1995 film"],
    ["Murder at the Vicarage", "1930 novel"],
    ["The Murder of Roger Ackroyd", "1926 novel"],
    ["Murders in the Rue Morgue", "1841 story"],
    ["The Killing of a Sacred Deer", "2017 film"],
    ["Killing in the Name", "song"],
    ["Stabbing Westward", "American band"],
    ["Homicide: Life on the Street", "TV series"],
    ["Murderers' Row", "1927 Yankees"],
    ["Assassination of Julius Caesar", "44 BC"],
    ["Assassination of Franz Ferdinand", "1914"],
    ["Disappearance of Amelia Earhart", "1937"],
    ["Julius Caesar", "Roman general (murdered in 44 BC)"],
    ["Thomas Becket", "murdered archbishop of Canterbury"],
    ["殺人の追憶", "2003年の韓国映画"],
    ["Skeet shooting", "sport"],
    ["Photo shooting", "photography"],
    ["Shooting star", "meteor"],
    ["Murder on the Orient Express", "1934 novel"],
    ["Killing Eve", "British spy thriller"],
    ["The Killing", "TV series"],
    ["Eamonn Holmes", "Northern Irish television presenter"],
    ["Don McLean", "American musician"],
    ["Benjamin Netanyahu", "Prime Minister of Israel"],
  ];
  test.each(shown)("%s", (title, description) => {
    expect(isSensitiveArticle(article(title, description))).toBe(false);
  });
});

describe("Most read lists", () => {
  const pages = (titles: string[]) => titles.map((title) => ({ title }));

  test("drops index pages in every edition but keeps real articles", () => {
    const out = visibleMostRead(
      pages([
        "Deaths_in_2026",
        "Liste_der_Bundesstraßen",
        "Lista_de_municipios",
        "Décès_en_2026",
        "2026_in_music",
        "List_of_X",
        "Listeria",
        "Don_McLean",
      ]) as never,
      "en",
      true,
      20
    ).map((p) => p.title);
    expect(out).toEqual(["Listeria", "Don_McLean"]);
  });

  test("respects the limit and drops crime pages only while Safe Feed is on", () => {
    const input = pages(["Killing_of_Someone", "Alan_Turing", "Ada_Lovelace"]) as never;
    expect(visibleMostRead(input, "en", false, 10)).toHaveLength(3);
    expect(visibleMostRead(input, "en", true, 10).map((p) => p.title)).toEqual(["Alan_Turing", "Ada_Lovelace"]);
    expect(visibleMostRead(input, "en", false, 1)).toHaveLength(1);
  });
});
