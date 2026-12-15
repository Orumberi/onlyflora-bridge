import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../public/theme.js", import.meta.url), "utf8");
const start = source.indexOf("  function coniferCategoryHref(");
const end = source.indexOf("  function installConiferNavigation()", start);
const resolve = vm.runInNewContext(source.slice(start, end) + "\nconiferCategoryHref", {URL});
const origin = "https://onlyflora.ru";

test("conifers links resolve from legacy routes and the pinned homepage fallback", () => {
  const expected = "/category/market/plants/hvoynye/";
  assert.equal(resolve("/market/plants/hvoynye/", "Хвойные", false, origin), expected);
  assert.equal(resolve("/category/market/plants/hvoynye//", "Хвойные", false, origin), expected);
  assert.equal(resolve("/", " Хвойные растения ", true, origin), expected);
  assert.equal(resolve(origin + expected + "?page=2#products", "Хвойные", false, origin), expected + "?page=2#products");
});

test("conifer repair leaves other categories, products, homepage and external links alone", () => {
  for (const [href, label, card] of [
    ["/", "Главная", false],
    ["/category/market/plants/bloki-zhivoy-izgorodi/hvoynye-2/", "Хвойные", false],
    ["/category/market/plants/hvoynye/tui/", "Туи", false],
    ["/tuya-smaragd/", "Хвойные растения", false],
    ["https://example.com/market/plants/hvoynye/", "Хвойные", true]
  ]) assert.equal(resolve(href, label, card, origin), null);
});
