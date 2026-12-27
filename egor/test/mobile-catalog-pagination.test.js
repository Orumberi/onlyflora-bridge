import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {JSDOM} from "jsdom";

const theme = readFileSync(new URL("../public/theme.js", import.meta.url), "utf8");
const install = theme.slice(theme.indexOf("  function installMobilePagination()"), theme.indexOf("  function coniferCategoryHref("));
const tick = () => new Promise(resolve => setTimeout(resolve, 10));
const row = id => `<li data-product-id="${id}"><div class="image"><a href="/plant-${id}/"><img src="/image-${id}.jpg"></a></div><a href="/plant-${id}/"><h2 class="product_title">Растение ${id}</h2></a><span class="price">${id} ₽</span></li>`;
const page = (ids, number, next, cls = "lazyloading-paging") => `<div id="product-list"><ul class="product-list">${ids.map(row).join("")}</ul><div class="${cls}"><ul class="pagination"><li class="selected"><a href="?page=${number}">${number}</a></li>${next ? `<li><a href="?sort=price&nursery=3&page=${next}">${next}</a></li>` : ""}</ul></div></div>`;

function fixture(mobile = true, cls = "lazyloading-paging") {
  const dom = new JSDOM(page([1, 2], 1, 2, cls), {url: "https://onlyflora.ru/category/plants/?sort=price&nursery=3", runScripts: "outside-only"});
  const w = dom.window;
  w.matchMedia = () => ({matches: mobile, addEventListener() {}});
  const source = w.document.querySelector(".product-list");
  const catalog = w.document.createElement("div");
  catalog.className = "of-mobile-catalog is-list";
  catalog.innerHTML = [1, 2].map(id => `<article class="of-mobile-card"><a href="/plant-${id}/">Растение ${id}</a></article>`).join("");
  source.before(catalog);
  source.dataset.ofMobileBuilt = "1";
  w.eval(install + "\ninstallMobilePagination();");
  return {dom, w, source, catalog, button: w.document.querySelector(".of-mobile-pagination button")};
}

test("mobile More appends pages, retains filters and list view, deduplicates and ends", async () => {
  const f = fixture();
  try {
    let calls = 0;
    let release;
    f.w.fetch = async (url, options) => {
      calls++;
      assert.equal(options.credentials, "same-origin");
      assert.match(url, /sort=price&nursery=3&page=2/);
      await new Promise(resolve => { release = resolve; });
      return {ok: true, text: async () => page([2, 3, 4], 2, 3)};
    };
    f.button.click();
    f.button.click();
    assert.equal(calls, 1);
    assert.equal(f.button.disabled, true);
    release();
    await tick();
    assert.equal(f.catalog.children.length, 4);
    assert.equal(f.source.children.length, 4);
    assert.equal(f.catalog.classList.contains("is-list"), true);
    assert.equal(f.catalog.lastElementChild.querySelector(".of-mobile-card-price").textContent, "4 ₽");
    assert.equal(f.catalog.lastElementChild.querySelector(".of-mobile-card-button").href, "https://onlyflora.ru/plant-4/");
    f.w.fetch = async url => {
      assert.match(url, /page=3/);
      return {ok: true, text: async () => page([5, 6], 3, null)};
    };
    f.button.click();
    await tick();
    assert.equal(f.catalog.children.length, 6);
    assert.equal(f.button.hidden, true);
    assert.match(f.w.document.querySelector('[role="status"]').textContent, /6/);
  } finally { f.dom.window.close(); }
});

test("failed, empty or repeated page keeps products and allows retry of the same URL", async () => {
  const f = fixture(true, "paging-nav");
  try {
    for (const response of [{ok: false}, {ok: true, text: async () => "<h1>404</h1>"}, {ok: true, text: async () => page([1, 2], 2, 3)}]) {
      f.w.fetch = async () => response;
      f.button.click();
      await tick();
      assert.equal(f.catalog.children.length, 2);
      assert.equal(f.button.disabled, false);
      assert.equal(f.button.hidden, false);
      assert.match(f.w.document.querySelector('[role="status"]').textContent, /повторить/);
    }
    f.w.fetch = async url => {
      assert.match(url, /page=2/);
      return {ok: true, text: async () => page([3], 2, null)};
    };
    f.button.click();
    await tick();
    assert.equal(f.catalog.children.length, 3);
  } finally { f.dom.window.close(); }
});

test("native appended products become visible without duplicate cards or controls", async () => {
  const f = fixture();
  try {
    f.source.insertAdjacentHTML("beforeend", row(3) + row(3));
    await tick();
    assert.equal(f.catalog.children.length, 3);
    assert.equal(f.w.document.querySelectorAll(".of-mobile-pagination").length, 1);
    f.w.eval(install + "\ninstallMobilePagination();");
    await tick();
    assert.equal(f.w.document.querySelectorAll(".of-mobile-pagination").length, 1);
  } finally { f.dom.window.close(); }
});

test("desktop pagination is left to the existing theme", async () => {
  const f = fixture(false);
  try {
    await tick();
    assert.equal(f.button, null);
    assert.equal(f.w.document.querySelector("#product-list").classList.contains("of-mobile-pagination-ready"), false);
  } finally { f.dom.window.close(); }
});

test("AJAX fragment and relative links are supported, and fallback navigation is available", async () => {
  const f = fixture();
  try {
    f.w.fetch = async () => ({ok:false});
    f.button.click(); await tick();
    assert.match(f.w.document.querySelector('[role="status"] a').href, /page=2/);
    f.w.fetch = async () => ({ok:true, url:"https://onlyflora.ru/category/plants/?page=2", text:async()=>'<ul class="product-list">'+row(3).replaceAll('/plant-3/', 'plant-3/')+'</ul>'});
    f.button.click(); await tick();
    assert.equal(f.catalog.children.length,3);
    assert.equal(f.catalog.lastElementChild.querySelector(".of-mobile-card-button").href,"https://onlyflora.ru/category/plants/plant-3/");
  } finally {f.dom.window.close();}
});
