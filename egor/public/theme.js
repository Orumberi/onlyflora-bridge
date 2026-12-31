(() => {
  "use strict";

  const current = document.currentScript;
  const endpoint = current?.src ? new URL("./", current.src) : null;
  const onlyTestResource = [...document.querySelectorAll("link[href],script[src]")]
    .some(el => /\/themes\/onlytest\//i.test(el.href || el.src || ""));
  const forcedOnlyTest = new URLSearchParams(location.search).get("set_force_theme") === "onlytest";
  const existingModernRoot = document.getElementById("onlyflora-modern-home");
  if (!endpoint || (!onlyTestResource && !forcedOnlyTest)) return;

  // Run before the duplicate-loader guard: the pinned loader may have already
  // rendered the homepage with a root-link fallback for "Хвойные растения".
  installConiferNavigation();
  installMobilePagination();
  installReadableMobileCards();
  installProductCategoryImages();

  installTouchAndCheckoutFix();

  function installReadableMobileCards() {
    if (document.getElementById("of-readable-mobile-cards-v1")) return;
    const style = document.createElement("style");
    style.id = "of-readable-mobile-cards-v1";
    style.textContent = `
      @media(max-width:767px){
        body #product-list ul.product-list li[data-product-id] .product_title,
        body #product-list ul.product-list li[data-product-id] .product:hover .product_title,
        body #product-list .of-mobile-card-title{
          display:block!important;position:static!important;height:auto!important;min-height:0!important;
          max-height:none!important;overflow:visible!important;white-space:normal!important;
          overflow-wrap:anywhere!important;-webkit-line-clamp:unset!important;line-height:1.28!important;
          box-sizing:border-box!important;opacity:1!important;mask-image:none!important;
        }
        body #product-list ul.product-list li[data-product-id] .product_details,
        body #product-list ul.product-list li[data-product-id] .summary{display:none!important;}
        body #product-list ul.product-list li[data-product-id] .border_holder,
        body #product-list ul.product-list li[data-product-id] .product_content{
          position:relative!important;height:auto!important;min-height:0!important;max-height:none!important;overflow:visible!important;
        }
        body #product-list ul.product-list li[data-product-id] .image_holder,
        body #product-list ul.product-list li[data-product-id] .image_holder .valign,
        body #product-list ul.product-list li[data-product-id] .image_holder .cover-container{
          min-height:0!important;height:auto!important;
        }
        body #product-list ul.product-list li[data-product-id] .image_holder img{
          min-height:0!important;height:auto!important;max-height:150px!important;object-fit:contain!important;
        }
        body #product-list .of-mobile-card-media img.is-category{object-fit:contain!important;}
      }
    `;
    document.head.append(style);
  }

  function installTouchAndCheckoutFix() {
    if (document.getElementById("of-touch-checkout-fix")) return;
    const style = document.createElement("style");
    style.id = "of-touch-checkout-fix";
    style.textContent = `
      @media (hover: none), (pointer: coarse) {
        ul.product-list li[data-product-id] .product_info {
          display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important;
        }
        ul.product-list li[data-product-id] .product:hover,
        ul.product-list li[data-product-id] .product:active { background-color:#fff!important;opacity:1!important; }
        ul.product-list li[data-product-id] .image { cursor:pointer; }
      }
      .of-duplicate-checkout-header { display:none!important; }
    `;
    document.head.append(style);
    const touch = () => matchMedia("(hover: none), (pointer: coarse)").matches;
    // The native theme handles touch as hover. On touch, open only the verified
    // product link when the picture or name is tapped; preserve all cart controls.
    document.addEventListener("click", event => {
      if (!touch() || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      const area = target?.closest("ul.product-list li[data-product-id] .image, ul.product-list li[data-product-id] .product_title");
      if (!area || target.closest("button,input,select,textarea,.rating,.product_buttons,.list_buttons")) return;
      const card = area.closest("li[data-product-id]");
      const link = [...card.querySelectorAll("a[href]")].find(a => a.querySelector(".product_title")) || card.querySelector("a.product_link[href]");
      if (!link || new URL(link.href, location.href).origin !== location.origin) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      location.assign(link.href);
    }, true);

    // Checkout template adds another logo and contact block even with the
    // normal page header present. Remove only the local duplicate, not the
    // main header or checkout controls. Keep the compact header if needed.
    const dedupeCheckout = () => {
      const order = document.getElementById("js-order-page");
      const primary = document.querySelector(".header .logo_holder .logo_link");
      if (!order || !primary || !primary.getClientRects().length) return;
      const siblings = [...order.parentElement.children];
      const end = siblings.indexOf(order);
      const logo = siblings.slice(0, end).reverse().find(el =>
        el.matches(".logo_holder[role='banner']") && el.querySelector(".logo_link"));
      if (!logo) return;
      logo.classList.add("of-duplicate-checkout-header");
      const contacts = logo.nextElementSibling;
      if (contacts?.matches(".header_inner") && !contacts.contains(order)) {
        contacts.classList.add("of-duplicate-checkout-header");
      }
    };
    dedupeCheckout();
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", dedupeCheckout, {once:true});
    window.addEventListener("load", dedupeCheckout, {once:true});
  }


  // OnlyFlora: resolve by botanical category except the explicit formed-plants section.
  // Run before the legacy duplicate-loader guard, as mobile cards may already exist.
  function installProductCategoryImages() {
    if (document.documentElement.dataset.ofCategoryImagesV3) return;
    document.documentElement.dataset.ofCategoryImagesV3 = "1";
    const categories = {"41":{"parent":"1","label":"Растения","file":"","path":"market/plants"},"42":{"parent":"41","label":"Лиственные деревья","file":"/wa-data/public/shop/img/listv.derev.png","path":"market/plants/listvennye-derevya"},"43":{"parent":"42","label":"Березы","file":"/wa-data/public/shop/img/beryoza.png","path":"market/plants/listvennye-derevya/berezy"},"44":{"parent":"42","label":"Вязы","file":"/wa-data/public/shop/img/vyaz.png","path":"market/plants/listvennye-derevya/vyazy"},"45":{"parent":"42","label":"Дубы","file":"/wa-data/public/shop/img/dub.png","path":"market/plants/listvennye-derevya/duby"},"46":{"parent":"42","label":"Ивы","file":"/wa-data/public/shop/img/iva.png","path":"market/plants/listvennye-derevya/ivy"},"47":{"parent":"42","label":"Клены","file":"/wa-data/public/shop/img/klyon.png","path":"market/plants/listvennye-derevya/kleny"},"48":{"parent":"42","label":"Липы","file":"/wa-data/public/shop/img/lipa.png","path":"market/plants/listvennye-derevya/lipy"},"49":{"parent":"42","label":"Рябины","file":"/wa-data/public/shop/img/ryabiny.png","path":"market/plants/listvennye-derevya/ryabiny"},"50":{"parent":"42","label":"Тополя","file":"/wa-data/public/shop/img/topol.png","path":"market/plants/listvennye-derevya/topolya"},"51":{"parent":"42","label":"Черемухи","file":"/wa-data/public/shop/img/cheryomukha.png","path":"market/plants/listvennye-derevya/cheremuhi"},"52":{"parent":"42","label":"Ясени","file":"/wa-data/public/shop/img/yasen.png","path":"market/plants/listvennye-derevya/yaseni"},"53":{"parent":"42","label":"Декоративные яблони","file":"/wa-data/public/shop/img/dekorativnye-yabloni.png","path":"market/plants/listvennye-derevya/dekorativnye-yabloni"},"54":{"parent":"42","label":"Другие лиственные деревья","file":"/wa-data/public/shop/img/dr.list.derev.png","path":"market/plants/listvennye-derevya/drugie-listvennye-derevya"},"55":{"parent":"41","label":"Лиственные кустарники","file":"/wa-data/public/shop/img/kustarniki.png","path":"market/plants/listvennye-kustarniki"},"56":{"parent":"55","label":"Барбарисы","file":"/wa-data/public/shop/img/barbarisy.png","path":"market/plants/listvennye-kustarniki/barbarisy"},"57":{"parent":"55","label":"Бересклеты","file":"/wa-data/public/shop/img/beresklet.png","path":"market/plants/listvennye-kustarniki/beresklety"},"58":{"parent":"55","label":"Боярышники","file":"/wa-data/public/shop/img/boyaryshnik.png","path":"market/plants/listvennye-kustarniki/boyaryshniki"},"59":{"parent":"55","label":"Вейгелы","file":"/wa-data/public/shop/img/veygela.png","path":"market/plants/listvennye-kustarniki/veygely"},"60":{"parent":"55","label":"Гортензии","file":"/wa-data/public/shop/img/gortenziya.png","path":"market/plants/listvennye-kustarniki/gortenzii"},"61":{"parent":"60","label":"Метельчатые","file":"","path":"market/plants/listvennye-kustarniki/gortenzii/metelchatye"},"62":{"parent":"60","label":"Древовидные","file":"","path":"market/plants/listvennye-kustarniki/gortenzii/drevovidnye"},"63":{"parent":"60","label":"Крупнолистные","file":"","path":"market/plants/listvennye-kustarniki/gortenzii/krupnolistnye"},"64":{"parent":"60","label":"Черешковые","file":"","path":"market/plants/listvennye-kustarniki/gortenzii/chereshkovye"},"65":{"parent":"55","label":"Дерены","file":"/wa-data/public/shop/img/dyoren.png","path":"market/plants/listvennye-kustarniki/dereny"},"66":{"parent":"55","label":"Жимолости","file":"/wa-data/public/shop/img/zhimolost.png","path":"market/plants/listvennye-kustarniki/zhimolosti"},"67":{"parent":"55","label":"Калины","file":"/wa-data/public/shop/img/kalina.png","path":"market/plants/listvennye-kustarniki/kaliny"},"68":{"parent":"55","label":"Кизильники","file":"/wa-data/public/shop/img/kizilnik.png","path":"market/plants/listvennye-kustarniki/kizilniki"},"69":{"parent":"55","label":"Лапчатки","file":"/wa-data/public/shop/img/lapchatka.png","path":"market/plants/listvennye-kustarniki/lapchatki"},"70":{"parent":"55","label":"Пузыреплодники","file":"/wa-data/public/shop/img/puzyreplodnik.png","path":"market/plants/listvennye-kustarniki/puzyreplodniki"},"71":{"parent":"55","label":"Сирени","file":"/wa-data/public/shop/img/siren.png","path":"market/plants/listvennye-kustarniki/sireni"},"72":{"parent":"55","label":"Спиреи","file":"/wa-data/public/shop/img/spireya.png","path":"market/plants/listvennye-kustarniki/spirei"},"73":{"parent":"55","label":"Чубушники","file":"/wa-data/public/shop/img/chubushnik.png","path":"market/plants/listvennye-kustarniki/chubushniki"},"74":{"parent":"55","label":"Другие кустарники","file":"/wa-data/public/shop/img/drugie-kustarniki.png","path":"market/plants/listvennye-kustarniki/drugie-kustarniki"},"83":{"parent":"41","label":"Многолетники","file":"/wa-data/public/shop/img/mnogoletniki.png","path":"market/plants/mnogoletniki"},"84":{"parent":"83","label":"Астильбы","file":"https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/84-9b42515966e3.webp","path":"market/plants/mnogoletniki/astilby"},"85":{"parent":"83","label":"Астры","file":"https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/85-11331a71e3be.webp","path":"market/plants/mnogoletniki/astry"},"86":{"parent":"83","label":"Гейхеры","file":"https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/86-0d894bdedd4b.webp","path":"market/plants/mnogoletniki/geyhery"},"87":{"parent":"83","label":"Герани","file":"https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/87-d89efa2f5485.webp","path":"market/plants/mnogoletniki/gerani"},"88":{"parent":"83","label":"Ирисы","file":"https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/88-3f9c4a99f8cf.webp","path":"market/plants/mnogoletniki/irisy"},"89":{"parent":"83","label":"Котовники","file":"https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/89-e85284f1cf9e.webp","path":"market/plants/mnogoletniki/kotovniki"},"90":{"parent":"83","label":"Лилейники","file":"https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/90-2122ee860fe4.webp","path":"market/plants/mnogoletniki/lileyniki"},"91":{"parent":"83","label":"Пионы","file":"https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/91-11590efcae07.webp","path":"market/plants/mnogoletniki/piony"},"92":{"parent":"83","label":"Шалфеи","file":"https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/92-cb844492d689.webp","path":"market/plants/mnogoletniki/shalfei"},"93":{"parent":"83","label":"Эхинацеи","file":"","path":"market/plants/mnogoletniki/ehinatsei"},"94":{"parent":"83","label":"Папоротники","file":"https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/94-aa85ecf29374.webp","path":"market/plants/mnogoletniki/paporotniki"},"95":{"parent":"83","label":"Другие многолетники","file":"https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/95-acbdf02f5be5.webp","path":"market/plants/mnogoletniki/drugie-mnogoletniki"},"96":{"parent":"41","label":"Декоративные злаки","file":"/wa-data/public/shop/img/dek.zlaki.png","path":"market/plants/dekorativnye-zlaki"},"97":{"parent":"96","label":"Вейники","file":"","path":"market/plants/dekorativnye-zlaki/veyniki"},"98":{"parent":"96","label":"Щучки","file":"","path":"market/plants/dekorativnye-zlaki/schuchki"},"99":{"parent":"96","label":"Молинии","file":"","path":"market/plants/dekorativnye-zlaki/molinii"},"100":{"parent":"96","label":"Колосняки","file":"","path":"market/plants/dekorativnye-zlaki/kolosnyaki"},"101":{"parent":"96","label":"Канареечники","file":"","path":"market/plants/dekorativnye-zlaki/kanareechniki"},"102":{"parent":"96","label":"Другие злаки","file":"","path":"market/plants/dekorativnye-zlaki/drugie-zlaki"},"103":{"parent":"41","label":"Почвопокровные","file":"","path":"market/plants/pochvopokrovnye"},"104":{"parent":"103","label":"Барвинок","file":"","path":"market/plants/pochvopokrovnye/barvinok"},"105":{"parent":"103","label":"Живучка","file":"","path":"market/plants/pochvopokrovnye/zhivuchka"},"106":{"parent":"103","label":"Яснотка","file":"","path":"market/plants/pochvopokrovnye/yasnotka"},"107":{"parent":"103","label":"Копытень","file":"","path":"market/plants/pochvopokrovnye/kopyten"},"108":{"parent":"103","label":"Другие","file":"","path":"market/plants/pochvopokrovnye/drugie"},"109":{"parent":"41","label":"Розы","file":"/wa-data/public/shop/img/rozy.png","path":"market/plants/rozy"},"110":{"parent":"109","label":"Чайно-гибридные","file":"","path":"market/plants/rozy/chayno-gibridnye"},"111":{"parent":"109","label":"Флорибунда","file":"","path":"market/plants/rozy/floribunda"},"112":{"parent":"109","label":"Плетистые","file":"","path":"market/plants/rozy/pletistye"},"113":{"parent":"109","label":"Почвопокровные","file":"","path":"market/plants/rozy/pochvopokrovnye-2"},"114":{"parent":"109","label":"Шрабы","file":"","path":"market/plants/rozy/shraby"},"115":{"parent":"109","label":"Бордюрные","file":"","path":"market/plants/rozy/bordyurnye"},"116":{"parent":"109","label":"Другие","file":"","path":"market/plants/rozy/drugie-2"},"117":{"parent":"41","label":"Лианы","file":"/wa-data/public/shop/img/liany.png","path":"market/plants/liany"},"118":{"parent":"117","label":"Девичий виноград","file":"","path":"market/plants/liany/devichiy-vinograd"},"119":{"parent":"117","label":"Жимолость","file":"","path":"market/plants/liany/zhimolost"},"120":{"parent":"117","label":"Гортензия черешковая","file":"","path":"market/plants/liany/gortenziya-chereshkovaya"},"121":{"parent":"117","label":"Другие лианы","file":"","path":"market/plants/liany/drugie-liany"},"122":{"parent":"41","label":"Плодовые","file":"/wa-data/public/shop/img/plodovye.png","path":"market/plants/plodovye"},"123":{"parent":"122","label":"Плодовые деревья","file":"","path":"market/plants/plodovye/plodovye-derevya"},"124":{"parent":"123","label":"Яблони","file":"","path":"market/plants/plodovye/plodovye-derevya/yabloni"},"125":{"parent":"123","label":"Груши","file":"","path":"market/plants/plodovye/plodovye-derevya/grushi"},"126":{"parent":"123","label":"Вишни","file":"","path":"market/plants/plodovye/plodovye-derevya/vishni"},"127":{"parent":"123","label":"Черешни","file":"","path":"market/plants/plodovye/plodovye-derevya/chereshni"},"128":{"parent":"123","label":"Другие","file":"","path":"market/plants/plodovye/plodovye-derevya/drugie-3"},"129":{"parent":"122","label":"Плодовые кустарники","file":"","path":"market/plants/plodovye/plodovye-kustarniki"},"130":{"parent":"122","label":"Ягодные культуры","file":"","path":"market/plants/plodovye/yagodnye-kultury"},"131":{"parent":"41","label":"Крупномеры","file":"","path":"market/plants/krupnomery"},"132":{"parent":"131","label":"Лиственные крупномеры","file":"","path":"market/plants/krupnomery/listvennye-krupnomery"},"133":{"parent":"131","label":"Хвойные крупномеры","file":"","path":"market/plants/krupnomery/hvoynye-krupnomery"},"134":{"parent":"41","label":"Формованные растения","file":"/wa-data/public/shop/img/bonsai.png","path":"market/plants/formovannye-rasteniya"},"135":{"parent":"134","label":"Шары","file":"","path":"market/plants/formovannye-rasteniya/shary"},"136":{"parent":"134","label":"Конусы","file":"","path":"market/plants/formovannye-rasteniya/konusy"},"137":{"parent":"134","label":"Спирали","file":"","path":"market/plants/formovannye-rasteniya/spirali"},"138":{"parent":"134","label":"Кубы","file":"","path":"market/plants/formovannye-rasteniya/kuby"},"139":{"parent":"134","label":"Арки","file":"","path":"market/plants/formovannye-rasteniya/arki"},"140":{"parent":"134","label":"Зонты","file":"","path":"market/plants/formovannye-rasteniya/zonty"},"141":{"parent":"134","label":"Ниваки","file":"","path":"market/plants/formovannye-rasteniya/nivaki"},"142":{"parent":"134","label":"Бонсай","file":"","path":"market/plants/formovannye-rasteniya/bonsay"},"143":{"parent":"134","label":"Мультиштамб","file":"","path":"market/plants/formovannye-rasteniya/multishtamb"},"144":{"parent":"134","label":"Другие формы","file":"","path":"market/plants/formovannye-rasteniya/drugie-formy"},"145":{"parent":"41","label":"Блоки живой изгороди","file":"/wa-data/public/shop/img/bzhi.png","path":"market/plants/bloki-zhivoy-izgorodi"},"146":{"parent":"145","label":"Лиственные","file":"","path":"market/plants/bloki-zhivoy-izgorodi/listvennye"},"147":{"parent":"145","label":"Хвойные","file":"","path":"market/plants/bloki-zhivoy-izgorodi/hvoynye-2"},"156":{"parent":"83","label":"Жимолости","file":"","path":"market/plants/mnogoletniki/zhimolosti"},"163":{"parent":"41","label":"Хвойные","file":"/wa-data/public/shop/img/khvoynye.png","path":"market/plants/hvoynye"},"164":{"parent":"163","label":"Ели","file":"/wa-data/public/shop/img/eli.png","path":"market/plants/hvoynye/eli"},"165":{"parent":"163","label":"Сосны","file":"/wa-data/public/shop/img/sosna.png","path":"market/plants/hvoynye/sosny"},"166":{"parent":"163","label":"Туи","file":"","path":"market/plants/hvoynye/tui"},"167":{"parent":"163","label":"Можжевельники","file":"/wa-data/public/shop/img/mozhzhevelnik.png","path":"market/plants/hvoynye/mozhzhevelniki"},"168":{"parent":"163","label":"Пихты","file":"/wa-data/public/shop/img/devochka-obnimaet-tsvetushchuyu-pikhtu.png","path":"market/plants/hvoynye/pihty"},"169":{"parent":"163","label":"Лиственницы","file":"/wa-data/public/shop/img/chatgpt-image-21-sent.-2026-g.-07_17_23.png","path":"market/plants/hvoynye/listvennitsy"},"170":{"parent":"163","label":"Другие хвойные","file":"","path":"market/plants/hvoynye/drugie-hvoynye"}};
    // Match complete leading genus words, not substrings (слива != ива).
    // Only overrides for unambiguous groups; other names use their own category.
    const groups = [
      [43,"береза|березы|betula"],[44,"вяз|вязы|ильм|ulmus"],[45,"дуб|дубы|quercus"],[46,"ива|ивы|salix"],[47,"клен|клены|acer"],[48,"липа|липы|tilia"],[49,"рябина|рябины|sorbus"],[50,"тополь|тополя|populus"],[51,"черемуха|черемухи|padus"],[52,"ясень|ясени|fraxinus"],
      [56,"барбарис|барбарисы|berberis"],[57,"бересклет|бересклеты|euonymus"],[58,"боярышник|боярышники|crataegus"],[59,"вейгела|вейгелы|weigela"],[60,"гортензия|гортензии|hydrangea"],[65,"дерен|дерены|cornus"],[66,"жимолость|жимолости|lonicera"],[67,"калина|калины|viburnum"],[68,"кизильник|кизильники|cotoneaster"],[69,"лапчатка|лапчатки|potentilla"],[70,"пузыреплодник|пузыреплодники|physocarpus"],[71,"сирень|сирени|syringa"],[72,"спирея|спиреи|spiraea"],[73,"чубушник|чубушники|philadelphus"],
      [109,"роза|розы|rosa"],[164,"ель|ели|picea"],[165,"сосна|сосны|pinus"],[166,"туя|туи|thuja"],[167,"можжевельник|можжевельники|juniperus"],[168,"пихта|пихты|abies"],[169,"лиственница|лиственницы|larix"],[170,"кипарисовик|тсуга|микробиота|псевдотсуга|лжетсуга|кедр|chamaecyparis|tsuga|microbiota|pseudotsuga|cedrus"],
      [84,"астильба|астильбы|astilbe"],[85,"астра|астры|aster|symphyotrichum"],[86,"гейхера|гейхеры|heuchera"],[87,"герань|герани|geranium"],[88,"ирис|ирисы|iris"],[89,"котовник|котовники|nepeta"],[90,"лилейник|лилейники|hemerocallis"],[91,"пион|пионы|paeonia"],[92,"шалфей|шалфеи|salvia"],[93,"эхинацея|эхинацеи|echinacea"],[94,"папоротник|папоротники|кочедыжник|адиантум|щитовник|страусник|оноклея|осмунда|чистоуст|многорядник|листовик|лунокучник|костенец|орляк|athyrium|adiantum|dryopteris|matteuccia|onoclea|osmunda|polystichum|asplenium"],[83,"лилия|георгина|георгин|дельфиниум|лабазник|гипсофила|кампанула|хоста|флокс|рудбекия|лилии|lilium|delphinium"],
      [96,"вейник|щучка|молиния|колосняк|канареечник|мискантус|овсяница|осока|просо|пеннисетум|calamagrostis|miscanthus|festuca"],
      [117,"клематис|девичий виноград|актинидия|плющ|ипомея|clematis"],[122,"арония|груша|груши|слива|сливы|вишня|вишни|черешня|абрикос|персик|смородина|крыжовник|малина|ежевика|клубника|земляника|голубика|aronia|pyrus"],[42,"бук|маакия|каштан|акация|робиния|граб|ольха|fagus"],[74,"форзиция|дейция|самшит|рододендрон|азалия|буддлея|снежноягодник"],
    ].map(([id, names]) => [String(id), new RegExp("^(?:" + names + ")(?=$|[^a-zа-я0-9])","i")]);
    const neutral = {file:"/wa-data/public/shop/themes/onlytest/img/dummy200.png",label:null};
    const normalize = s => (s || "").trim().toLowerCase().replace(/ё/g,"е");
    function namedCategory(name, actual) {
      const n = normalize(name);
      // Preserve approved form/hedge categories and distinguish climbing forms.
      if (/^(?:134|135|136|137|138|139|140|141|142|143|144|145|146|147)$/.test(actual||"")) return actual;
      if (/^(?:алиссум|аспарагус|бакопа|бальзамин|бегония|вербена|виола|лобелия|петуния)(?=$|[^а-я])/.test(n)) return "unclassified";
      if (/^(?:барвинок|живучка|яснотка|копытень|зеленчук)(?=$|[^а-я])/.test(n)) return "103";
      if (/^гортензия\s+черешков/.test(n)) return "120";
      if (/^жимолость\s+(?:каприфоль|вьющ)/.test(n)) return "119";
      if (/^яблон[яи](?=$|[^а-я])/.test(n)) return actual==="53" || /декоративн/.test(n) ? "53" : "124";
      return groups.find(([,re])=>re.test(n))?.[0] || actual;
    }
    function illustration(id) {
      if (id==="unclassified") return neutral;
      const recognized = !!categories[id];
      for (let n=0; id && n<10; n++) {
        const c=categories[id]; if(!c) return recognized ? neutral : null;
        if(c.file) return c;
        id=c.parent;
      }
      return recognized ? neutral : null;
    }
    const url = s => {try{return new URL(s,location.origin)}catch{return null}};
    const isOwn = s => /\/wa-data\/public\/shop\/products\//.test(url(s)?.pathname||"") && !/dummy|placeholder|no[-_]?image/i.test(s);
    const isFallback = s => !s || (url(s)?.origin === "https://orumberi-onlyflora-bridge-4b6b.twc1.net" && /^\/category-images\/\d+-[a-f0-9]+\.webp$/.test(url(s)?.pathname || "")) || /^data:image\//i.test(s) || /\/wa-data\/public\/shop\/img\/|\/assets\/categories\/|dummy|placeholder|no[-_ ]?image|no[-_ ]?photo/i.test(s);
    const sourceValues = img => img ? [img.getAttribute("data-src"), img.getAttribute("src"),img.currentSrc].filter(Boolean) : [];
    const ownSource = img => sourceValues(img).find(isOwn);
    const isReplaceable = img => !img || sourceValues(img).every(isFallback);
    const setSrc = (img,src) => {
      for (const attr of ["data-src","data-srcset","srcset","sizes"]) if(img.hasAttribute(attr)) img.removeAttribute(attr);
      if (img.getAttribute("src")!==src) img.setAttribute("src",src);
    };
    const nameFor = row => row.querySelector(".product_title, .of-mobile-card-title, [itemprop='name']")?.textContent?.trim() || "";
    const categoryFor = row => row?.getAttribute("data-cat")?.match(/^cat_id(\d+)$/)?.[1];
    // Form is a secondary classification: the primary botanical category stays intact.
    // Scope the shared illustration to this catalog branch and to details opened from it.
    const formedSection = value => {
      const page = url(value);
      const root = "/category/" + categories["134"].path;
      return Boolean(page && page.origin === location.origin &&
        (page.pathname === root || page.pathname.startsWith(root + "/")));
    };
    const formedList = formedSection(location.href);
    const formedDetail = () => formedSection(document.referrer) ||
      [...document.querySelectorAll(".breadcrumbs a[href], .breadcrumb a[href]")].some(a => formedSection(a.href));
    const listIllustration = (name, actual) => illustration(formedList ? "134" : namedCategory(name, actual));
    const nativeSelector = ".product-list li[data-product-id][data-cat]";
    const mediaSelector = ".image_holder img[itemprop='image'], .image img, img[itemprop='image']";
    const cardSelector = ".of-mobile-card";
    const hrefFor = row => row.querySelector(".product_title")?.closest("a[href]")?.href || row.querySelector(".image_holder a[href],.of-mobile-card-media")?.href;
    function apply(img, c) {
      if(!img||!c||!isReplaceable(img)) return false;
      setSrc(img,c.file);
      img.dataset.ofResolvedCategory="1";
      img.classList.remove("of-product-image-fallback");
      return true;
    }
    let pending=false;
    function scan() {
      pending=false;
      const byHref=new Map(), byId=new Map();
      for(const row of document.querySelectorAll(nativeSelector)){
        const img=row.querySelector(mediaSelector);
        const c=listIllustration(nameFor(row),categoryFor(row));
        const entry={c,own:ownSource(img)};
        if (hrefFor(row)) byHref.set(hrefFor(row),entry);
        byId.set(row.dataset.productId,entry);
        if(!entry.own) apply(img,c);
      }
      for(const card of document.querySelectorAll(cardSelector)){
        const media=card.querySelector(".of-mobile-card-media");
        if(!media) continue;
        const entry=byId.get(card.dataset.productId)||byHref.get(media.href);
        let img=media.querySelector("img");
        const own=entry?.own||ownSource(img);
        const c=entry?.c||listIllustration(nameFor(card),null);
        if(!img && (own||c)){img=document.createElement("img");img.alt=nameFor(card);img.loading="lazy";media.prepend(img);}
        if(!img) continue;
        if(own){
          if(isReplaceable(img)) setSrc(img,own);
          img.classList.remove("is-category");
          media.querySelector(".of-mobile-card-badge")?.remove();
        } else if(apply(img,c)){
          img.classList.toggle("is-category",Boolean(c.label));
          if(!c.label) media.querySelector(".of-mobile-card-badge")?.remove();
          if(c.label && !media.querySelector(".of-mobile-card-badge")){
            const badge=document.createElement("span");badge.className="of-mobile-card-badge";badge.textContent="Фото категории";media.append(badge);
          }
        }
      }
      const media=document.querySelector(".of-product-media");
      if(media && document.getElementById("cart-form")){
        const img=media.querySelector("img");
        const own=[...document.querySelectorAll(".product-gallery img,.product-image img,.product_image img,[data-product-gallery] img")].map(ownSource).find(Boolean) || ownSource(img);
        const og=document.querySelector('meta[property="og:image"]')?.content;
        if(!own && !isOwn(og)){
          const id=document.querySelector('meta[name="onlyflora-product-category"]')?.content;
          const name=document.querySelector("h1")?.textContent || "";
          const c=illustration(formedDetail() ? "134" : namedCategory(name,id));
          if(c && img && isReplaceable(img)){
            apply(img,c);
            const caption=media.querySelector(".of-product-media-caption");
            const label=c.label?"Фото категории «"+c.label+"»":"Изображение пока не добавлено";
            if(caption && caption.textContent!==label)caption.textContent=label;
          }
        }
      }
    }
    const schedule=()=>{if(!pending){pending=true;requestAnimationFrame(scan);}};
    const start=()=>{schedule();new MutationObserver(schedule).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["src","data-src","srcset","data-srcset","data-cat"]});};
    if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
  }

  // The inline mobile renderer is a snapshot of the first native product page.
  // Keep that view in sync and give it a loader independent of the hidden list's
  // scroll position. This also runs when the pinned loader already built the UI.
  function installMobilePagination() {
    if (document.documentElement.dataset.ofMobilePaginationV2 === "1") return;
    document.documentElement.dataset.ofMobilePaginationV2 = "1";
    document.documentElement.dataset.ofMobilePagination = "1";
    const mobile = window.matchMedia("(max-width: 767px)");
    const states = new WeakMap();
    const pagingSelector = ".lazyloading-paging, .paging-nav";
    const text = node => (node?.textContent || "").replace(/\s+/g, " ").trim();
    const nextPage = paging => {
      const current = Number(text(paging?.querySelector("li.selected a, li.selected, .current, [aria-current=page]"))) || Number(new URL(location.href).searchParams.get("page")) || 1;
      return [...(paging?.querySelectorAll("a[href]") || [])].map(link => {
        const url = new URL(link.getAttribute("href"), location.href);
        return {url, page: Number(url.searchParams.get("page"))};
      }).filter(item => item.url.origin === location.origin &&
        item.url.pathname === location.pathname && item.page > current)
        .sort((a, b) => a.page - b.page)[0]?.url.href || null;
    };
    const cardFor = row => {
      const name = row.querySelector('.product_title, [itemprop="name"]');
      const link = name?.closest("a[href]") || row.querySelector(".image a[href]");
      if (!link) return null;
      const card = document.createElement("article");
      card.className = "of-mobile-card";
      card.dataset.productId = row.dataset.productId;
      const media = document.createElement("a");
      media.className = "of-mobile-card-media";
      media.href = link.href;
      const original = row.querySelector('.image img, img[itemprop="image"], img');
      if (original) {
        const img = document.createElement("img");
        img.src = original.getAttribute("data-src") || original.currentSrc || original.src;
        img.alt = original.alt || text(name);
        img.loading = "lazy";
        media.append(img);
        if (original.classList.contains("of-category-image-fallback") || original.dataset.ofFallbackApplied === "category") {
          img.className = "is-category";
          const badge = document.createElement("span");
          badge.className = "of-mobile-card-badge";
          badge.textContent = "Фото категории";
          media.append(badge);
        }
      }
      const body = document.createElement("div");
      body.className = "of-mobile-card-body";
      const title = document.createElement("a");
      title.className = "of-mobile-card-title";
      title.href = link.href;
      title.textContent = text(name) || "Растение";
      const price = document.createElement("div");
      price.className = "of-mobile-card-price";
      price.textContent = text(row.querySelector(".price")) || "Цена по запросу";
      const choose = document.createElement("a");
      choose.className = "of-mobile-card-button";
      choose.href = link.href;
      choose.textContent = "Выбрать";
      body.append(title, price, choose);
      card.append(media, body);
      return card;
    };
    const sync = (source, catalog) => {
      const rows = [...source.querySelectorAll(":scope > [data-product-id]")];
      const cards = [...catalog.querySelectorAll(":scope > .of-mobile-card")];
      const byHref = new Map(rows.map(row => {
        const name = row.querySelector('.product_title, [itemprop="name"]');
        return [(name?.closest("a[href]") || row.querySelector(".image a[href]"))?.href, row.dataset.productId];
      }));
      for (const card of cards) {
        const id = byHref.get(card.querySelector("a[href]")?.href);
        if (!card.dataset.productId && id) card.dataset.productId = id;
      }
      const known = new Set(cards.map(card => card.dataset.productId));
      for (const row of rows) {
        if (known.has(row.dataset.productId)) continue;
        const card = cardFor(row);
        if (card) { catalog.append(card); known.add(row.dataset.productId); }
      }
    };
    const scan = () => {
      if (!mobile.matches) return;
      const source = document.querySelector('#product-list .product-list[data-of-mobile-built="1"]');
      const holder = source?.closest("#product-list");
      const catalog = holder?.querySelector(".of-mobile-catalog");
      if (!source || !catalog) return;
      // Shop-Script's automatic loader watches a now-hidden element. Stop only
      // that scrolling loader; cart, filtering and product handlers stay intact.
      if (window.jQuery?.fn?.lazyLoad) window.jQuery(window).lazyLoad("stop");
      holder.classList.add("of-mobile-pagination-ready");
      sync(source, catalog);
      let state = states.get(source);
      if (!state) {
        // A pinned legacy theme loader may have already created unusable controls.
        holder.querySelectorAll(".of-mobile-pagination").forEach(el => el.remove());
        const controls = document.createElement("div");
        controls.className = "of-mobile-pagination";
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Ещё";
        const status = document.createElement("p");
        status.setAttribute("role", "status");
        controls.append(button, status);
        catalog.after(controls);
        state = {button, status, controls, busy: false};
        states.set(source, state);
        button.addEventListener("click", async () => {
          const paging = holder.querySelector(pagingSelector);
          const url = nextPage(paging);
          if (state.busy || !url) return;
          state.busy = true;
          button.disabled = true;
          button.textContent = "Загрузка…";
          status.textContent = "";
          const abort = new AbortController();
          const timeout = setTimeout(() => abort.abort(), 15000);
          try {
            const response = await fetch(url, {credentials: "same-origin", signal: abort.signal});
            if (!response.ok) throw new Error("HTTP " + response.status);
            const page = new DOMParser().parseFromString(await response.text(), "text/html");
            const pageSource = page.querySelector("#product-list .product-list") || page.querySelector(".product-list");
            const rows = pageSource ? [...pageSource.querySelectorAll(":scope > [data-product-id]")] : [];
            // Some Shop-Script routes return an unwrapped AJAX product fragment.
            if (!pageSource && !rows.length) rows.push(...page.querySelectorAll("li[data-product-id]"));
            const base = response.url || url;
            for (const node of page.querySelectorAll("[href], [src], [data-src]")) {
              for (const attr of ["href", "src", "data-src"]) {
                const val = node.getAttribute(attr);
                if (val && !/^(?:#|data:|javascript:|mailto:|tel:)/i.test(val)) {
                  try { node.setAttribute(attr, new URL(val, base).href); } catch {}
                }
              }
            }
            if (!rows.length) throw new Error("Empty product page");
            if (!source.isConnected) return;
            const known = new Set([...source.children].map(row => row.dataset.productId));
            const fresh = rows.filter(row => !known.has(row.dataset.productId));
            if (!fresh.length) throw new Error("Repeated product page");
            for (const row of fresh) {
              row.querySelectorAll("script").forEach(script => script.remove());
              source.append(document.importNode(row, true));
            }
            const next = page.querySelector(pagingSelector);
            if (next) paging.replaceWith(document.importNode(next, true));
            else paging.remove();
            sync(source, catalog);
            status.textContent = "Показано товаров: " + catalog.querySelectorAll(".of-mobile-card").length;
          } catch {
            status.textContent = "Не удалось загрузить товары. Нажмите «Ещё», чтобы повторить, или ";
            const nextLink = document.createElement("a");
            nextLink.href = url;
            nextLink.textContent = "открыть следующую страницу";
            status.append(nextLink);
          } finally {
            clearTimeout(timeout);
            state.busy = false;
            button.disabled = false;
            button.textContent = "Ещё";
            button.hidden = !nextPage(holder.querySelector(pagingSelector));
          }
        });
      }
      if (!state.busy) state.button.hidden = !nextPage(holder.querySelector(pagingSelector));
    };
    const style = document.createElement("style");
    style.textContent = `
      .of-mobile-pagination{display:none}
      @media(max-width:767px){
        .of-mobile-pagination-ready .lazyloading-paging,.of-mobile-pagination-ready .paging-nav,
        .of-mobile-pagination-ready .lazyloading_holder,.of-mobile-pagination-ready .loading_holder{display:none!important}
        .of-mobile-pagination{display:block;text-align:center;padding:20px 12px}
        .of-mobile-pagination button{width:100%;min-height:48px;border:0;border-radius:14px;background:#087c3b;color:white;font:600 16px/1.3 Montserrat,Arial,sans-serif}
        .of-mobile-pagination button:disabled{opacity:.65}
        .of-mobile-pagination button[hidden]{display:none!important}
        .of-mobile-pagination p{margin:10px 0;color:#355448;font-size:14px}
      }`;
    document.head.append(style);
    let queued = false;
    new MutationObserver(records => {
      if (queued || !records.some(record => record.type === "attributes" ||
        record.target.closest?.("#product-list") || [...record.addedNodes].some(node =>
          node.nodeType === 1 && (node.matches?.("#product-list") || node.querySelector?.("#product-list"))))) return;
      queued = true;
      queueMicrotask(() => { queued = false; scan(); });
    }).observe(document.documentElement, {subtree: true, childList: true, attributes: true, attributeFilter: ["data-of-mobile-built"]});
    document.addEventListener("DOMContentLoaded", scan);
    mobile.addEventListener("change", scan);
    scan();
  }

  function coniferCategoryHref(href, label, isCategoryCard, origin) {
    let url;
    try { url = new URL(href, origin); } catch { return null; }
    if (url.origin !== origin) return null;
    const path = url.pathname.replace(/\/+$/, "");
    const categoryPath = "/category/market/plants/hvoynye/";
    if (path === "/market/plants/hvoynye" || path === categoryPath.slice(0, -1)) {
      return categoryPath + url.search + url.hash;
    }
    if (isCategoryCard && !path && /^хвойные(?: растения)?$/i.test(label.trim())) {
      return categoryPath;
    }
    return null;
  }

  function installConiferNavigation() {
    if (document.documentElement.dataset.ofConiferNavigation === "1") return;
    document.documentElement.dataset.ofConiferNavigation = "1";
    const repair = root => {
      const anchors = [...(root.querySelectorAll?.("a[href]") || [])];
      if (root.matches?.("a[href]")) anchors.unshift(root);
      for (const anchor of anchors) {
        const href = coniferCategoryHref(anchor.getAttribute("href"), anchor.textContent || "",
          anchor.matches(".of-category-card"), location.origin);
        if (href && anchor.getAttribute("href") !== href) anchor.setAttribute("href", href);
      }
    };
    repair(document);
    new MutationObserver(records => {
      for (const record of records) {
        if (record.type === "attributes") repair(record.target);
        else for (const node of record.addedNodes) if (node.nodeType === 1) repair(node);
      }
    }).observe(document.documentElement, {subtree: true, childList: true, attributes: true, attributeFilter: ["href"]});
  }

  function installMobileCartHotfix(root) {
    if (!(root instanceof HTMLElement) || root.dataset.mobileCartHotfix === "1") return;
    root.dataset.mobileCartHotfix = "1";
    const actions = root.querySelector(".of-actions");
    if (!(actions instanceof HTMLElement)) return;
    const links = [...actions.querySelectorAll("a.of-action[href]")];
    const cart = links.find(link => /\/(?:order|cart)\/?(?:[?#]|$)/i.test(link.href));
    const account = links.find(link => /\/my\/?(?:[?#]|$)/i.test(link.href)) || links.at(-1);
    if (!(cart instanceof HTMLAnchorElement)) return;
    cart.classList.add("of-action-cart");
    cart.setAttribute("aria-label", "Корзина");
    account?.classList.add("of-action-account");
    links.filter(link => link !== cart && link !== account).forEach(link => link.classList.add("of-action-favorites"));

    const icon = cart.querySelector(".of-action-icon");
    if (icon instanceof HTMLElement) {
      icon.setAttribute("aria-hidden", "true");
      icon.innerHTML = '<svg viewBox="0 0 24 24" focusable="false"><path d="M3 4h2l1.7 10.1a2 2 0 0 0 2 1.7h7.8a2 2 0 0 0 1.9-1.4L21 7H6.1M9 20h.01M17 20h.01"/></svg>';
    }
    let badge = cart.querySelector(".of-cart-count");
    if (!(badge instanceof HTMLElement)) {
      badge = document.createElement("b");
      badge.className = "of-cart-count";
      badge.hidden = true;
      cart.append(badge);
    }

    if (!document.getElementById("of-mobile-cart-hotfix-style")) {
      const style = document.createElement("style");
      style.id = "of-mobile-cart-hotfix-style";
      style.textContent = `
        .of-action-icon svg{display:block;width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
        .of-action-cart{position:relative}
        .of-cart-count{position:absolute;top:-7px;right:-7px;min-width:19px;height:19px;padding:0 5px;border:2px solid #fff;border-radius:999px;background:#0a9142;color:#fff;font-size:11px;line-height:15px;font-weight:850;text-align:center;box-sizing:border-box}
        .of-cart-toast{position:fixed;z-index:10020;top:10px;left:50%;display:flex;align-items:center;justify-content:space-between;gap:12px;width:calc(100% - 28px);max-width:460px;min-height:50px;padding:0 14px;border-radius:16px;background:#0d7f3b;color:#fff!important;box-shadow:0 14px 36px rgba(11,86,43,.28);text-decoration:none!important;opacity:0;pointer-events:none;transform:translate(-50%,-18px);transition:opacity .2s ease,transform .2s ease;box-sizing:border-box;font-size:13px}
        .of-cart-toast strong{color:#fff;white-space:nowrap}.of-cart-toast.is-visible{opacity:1;pointer-events:auto;transform:translate(-50%,0)}
        @media(max-width:980px){.of-actions .of-action-favorites{display:none!important}.of-actions{display:flex!important;gap:8px!important}.of-actions .of-action-cart,.of-actions .of-action-account{display:inline-flex!important;width:42px;height:42px;justify-content:center;border:1px solid #d6e4da;border-radius:14px;background:#fff;color:#173a28!important;box-shadow:0 5px 16px rgba(22,74,45,.08)}.of-action span:not(.of-action-icon):not(.of-cart-count){display:none!important}}
      `;
      document.head.append(style);
    }

    let count = 0;
    let timer = 0;
    const readCount = () => {
      for (const counter of [...document.querySelectorAll(".cart_count, .cart-count, [data-cart-count]")]) {
        if (root.contains(counter)) continue;
        const match = (counter.getAttribute("data-cart-count") || counter.textContent || "").match(/\d+/);
        if (match) return Number(match[0]);
      }
      return 0;
    };
    const showToast = () => {
      let toast = root.querySelector(".of-cart-toast");
      if (!(toast instanceof HTMLAnchorElement)) {
        toast = document.createElement("a");
        toast.className = "of-cart-toast";
        toast.href = cart.href;
        toast.innerHTML = "<span>Товар добавлен</span><strong>Открыть корзину →</strong>";
        root.append(toast);
      }
      toast.classList.add("is-visible");
      clearTimeout(timer);
      timer = window.setTimeout(() => toast.classList.remove("is-visible"), 3800);
    };
    const sync = notify => {
      const next = readCount();
      badge.textContent = String(next);
      badge.hidden = next < 1;
      if (notify && next > count) showToast();
      count = next;
    };
    sync(false);
    new MutationObserver(mutations => {
      const changed = mutations.some(mutation => {
        if (root.contains(mutation.target)) return false;
        const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
        return Boolean(target?.closest(".cart, .cart-summary, .cart_panel_holder, #cart-form, form.purchase"));
      });
      if (changed) sync(true);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  const purchaseCartIcon = '<span class="of-purchase-cart-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M3 4h2l1.7 10.1a2 2 0 0 0 2 1.7h7.8a2 2 0 0 0 1.9-1.4L21 7H6.1M9 20h.01M17 20h.01"/></svg></span>';

  function normalizePurchaseButtons(root = document) {
    const selector = ".product-list button.button100, #cart-form .product_cart_button";
    const buttons = root.matches?.(selector)
      ? [root]
      : [...(root.querySelectorAll?.(selector) || [])];
    for (const button of buttons) {
      if (!(button instanceof HTMLButtonElement) || button.dataset.ofCartIcon === "1") continue;
      button.dataset.ofCartIcon = "1";
      button.querySelectorAll("i.extra-icon-cart4, i[class*='cart']").forEach(icon => icon.remove());
      button.insertAdjacentHTML("afterbegin", purchaseCartIcon);
      button.setAttribute("aria-label", button.closest(".product-list") ? "Добавить товар в корзину" : "В корзину");
    }
  }

  function installMobileCatalogueHotfix() {
    if (!document.getElementById("of-mobile-catalogue-hotfix-style")) {
      const style = document.createElement("style");
      style.id = "of-mobile-catalogue-hotfix-style";
      style.textContent = `
        .of-purchase-cart-icon{display:inline-flex;flex:0 0 auto;width:20px;height:20px;margin-right:8px;align-items:center;justify-content:center;vertical-align:middle}
        .of-purchase-cart-icon svg{display:block;width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
        #cart-form .product_cart_button>i.extra-icon-cart4,.product-list button.button100>i.extra-icon-cart4{display:none!important}
        @media(max-width:640px){
          ul.product-list{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;align-items:stretch!important;gap:12px!important;margin:0!important;padding:0 8px!important;list-style:none!important}
          ul.product-list>li.clearfix{display:none!important}
          ul.product-list>li[data-product-id]{display:block!important;float:none!important;width:auto!important;max-width:none!important;height:auto!important;min-height:0!important;margin:0!important;padding:0!important;box-sizing:border-box!important}
          ul.product-list>li[data-product-id] .product,ul.product-list>li[data-product-id] .product:hover{position:relative!important;width:100%!important;height:100%!important;min-height:0!important;margin:0!important;overflow:hidden!important;border:1px solid #dbe7df!important;border-radius:20px!important;background:#fff!important;box-shadow:0 5px 16px rgba(20,65,41,.07)!important;opacity:1!important;transform:none!important}
          ul.product-list>li[data-product-id] form.purchase{position:relative!important;display:flex!important;flex-direction:column!important;width:100%!important;height:100%!important;min-height:0!important;margin:0!important;padding:0!important;background:#fff!important;opacity:1!important}
          ul.product-list>li[data-product-id] .image{position:relative!important;display:block!important;width:100%!important;height:auto!important;min-height:0!important;aspect-ratio:1/1!important;margin:0!important;padding:0!important;overflow:hidden!important;background:#eef7f1!important}
          ul.product-list>li[data-product-id] .image .valign,ul.product-list>li[data-product-id] .image .cover-container{display:block!important;width:100%!important;height:100%!important;min-height:0!important;margin:0!important;padding:0!important;line-height:normal!important}
          ul.product-list>li[data-product-id] .image img{display:block!important;width:100%!important;height:100%!important;min-height:0!important;margin:0!important;padding:0!important;object-fit:cover!important;object-position:center!important;opacity:1!important}
          ul.product-list>li[data-product-id] .image img.of-product-image-fallback{padding:10px!important;object-fit:contain!important;background:#f4f9f6!important}
          ul.product-list>li[data-product-id] .rating,ul.product-list>li[data-product-id] .product_info,ul.product-list>li[data-product-id] .product_buttons,ul.product-list>li[data-product-id] .list_buttons{display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important;animation:none!important}
          ul.product-list>li[data-product-id] .product:before,ul.product-list>li[data-product-id] .product:after,ul.product-list>li[data-product-id] form.purchase:before,ul.product-list>li[data-product-id] form.purchase:after{display:none!important;content:none!important}
          ul.product-list>li[data-product-id] form.purchase>a{display:block!important;color:#163729!important;text-decoration:none!important}
          ul.product-list>li[data-product-id] .product_title{display:-webkit-box!important;height:2.55em!important;min-height:2.55em!important;max-height:2.55em!important;margin:0!important;padding:11px 11px 0!important;overflow:hidden!important;color:#16412e!important;font-size:15px!important;font-weight:750!important;line-height:1.28!important;text-align:left!important;white-space:normal!important;overflow-wrap:anywhere!important;-webkit-box-orient:vertical!important;-webkit-line-clamp:2!important}
          ul.product-list>li[data-product-id] .pricing{display:block!important;margin:0!important;padding:10px 11px 9px!important;text-align:left!important}
          ul.product-list>li[data-product-id] .price{display:block!important;color:#087c3b!important;font-size:20px!important;font-weight:850!important;line-height:1.05!important;text-align:left!important;white-space:normal!important}
          ul.product-list>li[data-product-id] .offers{display:block!important;width:100%!important;height:auto!important;min-height:0!important;margin-top:auto!important;padding:0 11px 11px!important;box-sizing:border-box!important;background:#fff!important;opacity:1!important}
          ul.product-list>li[data-product-id] .item-qty{display:none!important}
          ul.product-list>li[data-product-id] .submit_v2_button_holder{display:block!important;width:100%!important;margin:0!important;padding:0!important;text-align:left!important}
          ul.product-list>li[data-product-id] button.button100{display:inline-flex!important;align-items:center!important;justify-content:center!important;width:100%!important;min-width:0!important;height:42px!important;margin:0!important;padding:0 10px!important;border:0!important;border-radius:12px!important;background:#087c3b!important;color:#fff!important;font-size:13px!important;font-weight:800!important;line-height:1!important;box-shadow:none!important;opacity:1!important;visibility:visible!important}
          ul.product-list>li[data-product-id] button.button100 .of-purchase-cart-icon{width:17px;height:17px;margin-right:6px}
        }
      `;
      document.head.append(style);
    }
    normalizePurchaseButtons();
    if (document.documentElement.dataset.ofCatalogueObserver === "1") return;
    document.documentElement.dataset.ofCatalogueObserver = "1";
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element) normalizePurchaseButtons(node);
        }
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  installMobileCatalogueHotfix();

  // Keep this small mobile-only correction independent of the pinned theme.css.
  // Existing Shop-Script submit handlers, stock checks and desktop styles stay intact.
  if (!document.getElementById("of-mobile-product-typography-20261214")) {
    const style = document.createElement("style");
    style.id = "of-mobile-product-typography-20261214";
    style.textContent = `
      @media (max-width: 767px) {
        /* The native list is the data source for the mobile grid, not a second view.
           Outrank onlyflora-inner-app-v1 even when that style loads later. */
        body.of-mobile-catalog-ready .product-list[data-of-mobile-built="1"] {
          display: none !important;
        }
        body #product-features {
          width: 100% !important;
          min-width: 0 !important;
          table-layout: fixed !important;
          border-collapse: collapse;
        }
        body #product-features,
        body #product-features td,
        body #product-features th,
        body #product-features td :is(a, span, p) {
          font-family: Montserrat, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif !important;
          font-size: 15px !important;
          font-weight: 400 !important;
          line-height: 1.55 !important;
          letter-spacing: normal !important;
          color: #173a2b !important;
          white-space: normal !important;
          word-break: normal !important;
          overflow-wrap: break-word !important;
        }
        body #product-features td,
        body #product-features th {
          padding: 12px 10px !important;
          vertical-align: top !important;
        }
        body #product-features td.name {
          width: 44% !important;
          box-sizing: border-box !important;
          font-weight: 500 !important;
          overflow-wrap: normal !important;
        }
        body #cart-form button.product_cart_button[data-of-cart-icon] {
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          gap: 8px !important;
          box-sizing: border-box !important;
          min-height: 52px !important;
          height: auto !important;
          max-width: 100% !important;
          padding: 14px 18px !important;
          border: 0 !important;
          border-radius: 14px !important;
          background: #008a3b !important;
          color: #fff !important;
          box-shadow: 0 4px 12px rgba(0, 100, 45, .12) !important;
          font: 600 16px/1.3 Montserrat, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif !important;
          text-transform: none !important;
          letter-spacing: normal !important;
          white-space: normal !important;
        }
        body #cart-form button.product_cart_button > span:not(.of-purchase-cart-icon) {
          font: inherit !important;
          text-transform: none !important;
        }
        body #cart-form button.product_cart_button .of-purchase-cart-icon {
          position: static !important;
          width: 20px !important;
          height: 20px !important;
          margin: 0 !important;
          flex: 0 0 20px !important;
        }
        body #cart-form button.product_cart_button:focus-visible {
          outline: 3px solid #78c99c !important;
          outline-offset: 3px;
        }
      }
    `;
    document.head.append(style);
  }

  if (existingModernRoot) {
    installMobileCartHotfix(existingModernRoot);
    return;
  }

  const assetUrl = path => new URL(path, endpoint).href;
  const productPlaceholder = "data:image/jpeg;base64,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";
  const missingImagePattern = /(?:dummy|no[-_ ]?image|no[-_ ]?photo|nophoto|placeholder|default[-_ ]?(?:product|image))/i;
  const productContextSelector = [
    ".product-card",
    ".product",
    ".product-item",
    ".product-list-item",
    ".products li",
    ".product-list li",
    "[data-product-id]",
    "[class*='product'][class*='item']",
    "[class*='product'][class*='card']"
  ].join(",");

  function isProductImage(image) {
    return image instanceof HTMLImageElement && Boolean(image.closest(productContextSelector));
  }

  function useProductPlaceholder(image) {
    if (!isProductImage(image)) return;
    const currentFallback = image.dataset.ofFallbackApplied || "";
    if (currentFallback === "generic" && image.src === productPlaceholder) return;
    image.dataset.ofFallbackApplied = "generic";
    image.removeAttribute("data-src");
    image.removeAttribute("data-srcset");
    image.removeAttribute("srcset");
    image.removeAttribute("sizes");
    image.src = productPlaceholder;
    image.alt ||= "Изображение товара";
    image.classList.add("of-product-image-fallback");
    image.classList.remove("of-category-image-fallback");
  }

  function cleanLeakedTemplateComments(root = document) {
    if (root instanceof Text) {
      root.nodeValue = (root.nodeValue || "").replace(/\{\*\s*PRO\s+version\s*\*\}/gi, "");
      return;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const leakedComment = /\{\*\s*PRO\s+version\s*\*\}/gi;
    let node;
    while ((node = walker.nextNode())) {
      if (leakedComment.test(node.nodeValue || "")) node.nodeValue = node.nodeValue.replace(leakedComment, "");
      leakedComment.lastIndex = 0;
    }
  }

  function applyProductFallbacks(root = document) {
    const images = root instanceof HTMLImageElement
      ? [root]
      : [...(root.querySelectorAll?.("img") || [])];
    for (const image of images) {
      const source = ["src", "data-src", "srcset", "data-srcset"]
        .map(attribute => image.getAttribute(attribute) || "")
        .join(" ");
      const transparentLoader = /^data:image\/gif;base64,R0lGODlhAQABA/i.test(image.getAttribute("src") || "");
      const inheritedWrongCategoryFallback = image.dataset.ofFallbackApplied === "category"
        || image.classList.contains("of-category-image-fallback");
      if (isProductImage(image) && (inheritedWrongCategoryFallback || !source.trim() || transparentLoader || missingImagePattern.test(source))) {
        useProductPlaceholder(image);
      }
    }
  }

  const cookiePolicyMarkup = `
    <div class="of-cookie-policy-backdrop" role="presentation">
      <section class="of-cookie-policy-dialog" role="dialog" aria-modal="true" aria-labelledby="of-cookie-policy-title">
        <button class="of-cookie-policy-close" type="button" aria-label="Закрыть">×</button>
        <h2 id="of-cookie-policy-title">Политика использования файлов cookie</h2>
        <p><strong>Редакция от 14 сентября 2026 года</strong></p>
        <h3>Что такое cookie</h3>
        <p>Cookie — небольшие фрагменты данных, которые сайт onlyflora.ru сохраняет в браузере пользователя. К ним относятся идентификаторы сессии, настройки и иные технические сведения.</p>
        <h3>Для чего они используются</h3>
        <ul>
          <li><strong>Необходимые</strong> — обеспечивают безопасность, работу корзины, авторизацию, оформление заказа и сохранение сессии.</li>
          <li><strong>Функциональные</strong> — запоминают выбранные настройки и делают использование сайта удобнее.</li>
          <li><strong>Аналитические</strong> — помогают оценивать посещаемость и улучшать сайт; применяются после выбора пользователя, когда это требуется.</li>
          <li><strong>Рекламные</strong> — используются только при подключении соответствующих сервисов и наличии правового основания.</li>
        </ul>
        <h3>Управление cookie</h3>
        <p>Необязательные cookie можно отклонить кнопкой «Только необходимые». Сохранённые cookie можно удалить или запретить в настройках браузера. Запрет необходимых cookie может нарушить работу корзины, авторизации и оформления заказа.</p>
        <h3>Оператор и контакты</h3>
        <p>ИП Костына Анатолий Романович, ИНН 480901738236, ОГРНИП 322508100287772. Вопросы: <a href="mailto:agro@onlyflora.ru">agro@onlyflora.ru</a>.</p>
        <button class="of-cookie-policy-done" type="button">Закрыть</button>
      </section>
    </div>`;

  function openCookiePolicy(event) {
    event?.preventDefault();
    document.getElementById("of-cookie-policy-modal")?.remove();
    const host = document.createElement("div");
    host.id = "of-cookie-policy-modal";
    host.innerHTML = `<style>
      .of-cookie-policy-backdrop{position:fixed;inset:0;z-index:2147483647;background:rgba(14,31,22,.62);display:grid;place-items:center;padding:18px}
      .of-cookie-policy-dialog{position:relative;width:min(760px,100%);max-height:min(82vh,760px);overflow:auto;background:#fff;color:#183426;border-radius:18px;padding:28px;box-shadow:0 24px 80px rgba(0,0,0,.32);font:15px/1.55 Arial,sans-serif}
      .of-cookie-policy-dialog h2{margin:0 44px 8px 0;color:#246b3d;font-size:25px;line-height:1.2}
      .of-cookie-policy-dialog h3{margin:20px 0 6px;font-size:18px;color:#1f5131}
      .of-cookie-policy-dialog p,.of-cookie-policy-dialog ul{margin:8px 0}.of-cookie-policy-dialog ul{padding-left:22px}
      .of-cookie-policy-dialog a{color:#246b3d}.of-cookie-policy-close{position:absolute;right:14px;top:10px;border:0;background:transparent;color:#183426;font:32px/1 Arial;cursor:pointer}
      .of-cookie-policy-done{display:block;margin:22px 0 0 auto;border:0;border-radius:10px;background:#2d7a49;color:#fff;padding:11px 20px;font-weight:700;cursor:pointer}
      @media(max-width:600px){.of-cookie-policy-backdrop{padding:8px}.of-cookie-policy-dialog{max-height:92vh;border-radius:14px;padding:20px}.of-cookie-policy-dialog h2{font-size:21px}}
    </style>${cookiePolicyMarkup}`;
    const close = () => host.remove();
    host.addEventListener("click", click => {
      if (click.target === host.querySelector(".of-cookie-policy-backdrop") || click.target.closest(".of-cookie-policy-close,.of-cookie-policy-done")) close();
    });
    document.body.append(host);
    host.querySelector(".of-cookie-policy-close")?.focus();
  }

  function bindCookieDetails(root = document) {
    const links = root.matches?.(".ofcb-details") ? [root] : [...(root.querySelectorAll?.(".ofcb-details") || [])];
    for (const link of links) {
      if (link.dataset.ofCookieDetailsBound === "1") continue;
      link.dataset.ofCookieDetailsBound = "1";
      link.href = "#of-cookie-policy";
      link.addEventListener("click", openCookiePolicy);
    }
  }

  const marketplaceRulesPath = "/site/marketplace-rules/";

  function bindMarketplaceRulesLink(root = document) {
    const aboutSelector = 'a[href="/about/"],a[href$="/about/"]';
    const aboutLinks = root.matches?.(aboutSelector)
      ? [root]
      : [...(root.querySelectorAll?.(aboutSelector) || [])];

    for (const aboutLink of aboutLinks) {
      const listItem = aboutLink.closest("li");
      const submenu = [...(listItem?.children || [])].find(child => child.tagName === "UL");
      if (!submenu) continue;
      const alreadyAdded = [...submenu.querySelectorAll("a[href]")]
        .some(link => new URL(link.href, location.origin).pathname === marketplaceRulesPath);
      if (alreadyAdded) continue;

      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = marketplaceRulesPath;
      link.title = "Правила работы торговой площадки";
      link.textContent = "Правила работы торговой площадки";
      item.append(link);
      submenu.append(item);
    }
  }

  const cartPage = location.pathname.replace(/\/+$/, "") === "/cart";

  function modernizeEmptyCart(root = document) {
    if (!cartPage) return;
    const emptyImages = root.matches?.(".error-img")
      ? [root]
      : [...(root.querySelectorAll?.(".error-img") || [])];
    for (const image of emptyImages) {
      if (image.dataset.ofModernCartEmpty === "1") continue;
      image.dataset.ofModernCartEmpty = "1";
      image.style.backgroundImage = `url("${assetUrl("assets/cart-empty-girl.webp")}")`;
    }
  }

  const categoryPage = location.pathname.replace(/\/+$/, "").startsWith("/category/");

  function modernizeCategoryContent() {
    if (!categoryPage) return;

    for (const heading of document.querySelectorAll(".well.align-center .h2")) {
      if (!/в этой категории нет ни одного товара/i.test(heading.textContent || "")) continue;
      const box = heading.closest(".well.align-center");
      if (!box || box.dataset.ofModernEmpty === "1") continue;
      box.dataset.ofModernEmpty = "1";
      const title = document.createElement("div");
      title.className = "h2";
      title.textContent = "В этой категории пока нет опубликованных предложений.";
      const text = document.createElement("p");
      text.textContent = "Проверьте торговую площадку или отправьте список растений Егору Григорьевичу.";
      const actions = document.createElement("div");
      actions.style.paddingTop = "18px";
      const market = document.createElement("a");
      market.href = "/category/market/";
      market.className = "button";
      market.textContent = "Торговая площадка";
      const picker = document.createElement("button");
      picker.type = "button";
      picker.className = "button gray";
      picker.dataset.ofCategoryEgor = "1";
      picker.textContent = "Подобрать растения";
      actions.append(market, document.createTextNode(" "), picker);
      box.replaceChildren(title, text, actions);
    }

    const benefitCopy = [
      ["fa-leaf", "Предложения питомников", "Собираем реальные предложения питомников и садовых центров со всей России."],
      ["fa-search", "Подбор растений", "Загрузите фото или список — Егор Григорьевич поможет найти подходящие позиции."],
      ["fa-truck", "Доставка по согласованию", "Стоимость, сроки и способ доставки зависят от поставщика и региона заказа."],
    ];
    for (const list of document.querySelectorAll("ul.bullets.v1")) {
      if (list.dataset.ofModernBenefits === "1") continue;
      const labels = [...list.querySelectorAll(".bullet-heading")].map(node => (node.textContent || "").trim());
      if (!["Доставка по России", "Оплата онлайн", "Магазин в Москве"].every(label => labels.includes(label))) continue;
      list.dataset.ofModernBenefits = "1";
      const items = benefitCopy.map(([icon, title, copy]) => {
        const item = document.createElement("li");
        item.className = "item col-md-4 col-sm-4 editor_content bullet-item";
        const mark = document.createElement("i");
        mark.className = `bullet-icon fa ${icon}`;
        mark.setAttribute("aria-hidden", "true");
        const body = document.createElement("div");
        body.className = "bullet-body";
        const heading = document.createElement("div");
        heading.className = "bullet-heading";
        heading.textContent = title;
        body.append(heading, document.createTextNode(copy));
        item.append(mark, body);
        return item;
      });
      list.replaceChildren(...items);
    }

    for (const heading of document.querySelectorAll(".social-likes-head")) {
      if (!/рассказать друзьям/i.test(heading.textContent || "")) continue;
      const box = heading.parentElement;
      if (box?.querySelector(".ya-share2")) box.remove();
    }
  }

  document.addEventListener("click", event => {
    const picker = event.target.closest?.("[data-of-category-egor]");
    if (!picker) return;
    event.preventDefault();
    document.dispatchEvent(new CustomEvent("onlyflora:open-egor"));
  });

  document.addEventListener("error", event => {
    if (!(event.target instanceof HTMLImageElement)) return;
    useProductPlaceholder(event.target);
  }, true);

  applyProductFallbacks();
  cleanLeakedTemplateComments();
  bindCookieDetails();
  bindMarketplaceRulesLink();
  modernizeEmptyCart();
  modernizeCategoryContent();
  new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof Element) {
          applyProductFallbacks(node);
          cleanLeakedTemplateComments(node);
          bindCookieDetails(node);
          bindMarketplaceRulesLink(node);
          modernizeEmptyCart(node);
          modernizeCategoryContent();
        } else if (node instanceof Text) {
          cleanLeakedTemplateComments(node);
        }
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  if (!document.getElementById("onlyflora-modern-theme-style")) {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = assetUrl("theme.css");
    stylesheet.id = "onlyflora-modern-theme-style";
    document.head.append(stylesheet);
  }

  const path = location.pathname.replace(/\/+$/, "") || "/";
  const homePaths = new Set(["/", "/site"]);
  const isHome = homePaths.has(path);
  const isMarketplace = new Set(["/category/market", "/market"]).has(path);

  const normalize = value => String(value || "").replace(/\s+/g, " ").trim().toLocaleLowerCase("ru");
  const oldBody = document.body;

  function findLink(labels, fallback = "/") {
    const wanted = labels.map(normalize);
    const candidates = [...document.querySelectorAll("a[href]")];
    const exact = candidates.find(a => wanted.includes(normalize(a.textContent)));
    const partial = candidates.find(a => wanted.some(label => normalize(a.textContent).includes(label)));
    return (exact || partial)?.href || fallback;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, symbol => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[symbol]);
  }

  function findImageForLink(link) {
    const direct = link?.querySelector("img");
    if (direct?.currentSrc || direct?.src) return direct.currentSrc || direct.src;
    const parentImage = link?.parentElement?.querySelector("img");
    return parentImage?.currentSrc || parentImage?.src || "";
  }

  function findCategory(label, image) {
    const href = label === "Хвойные растения"
      ? "/category/market/plants/hvoynye/"
      : findLink([label], "/");
    return { label, href, image: assetUrl(image) };
  }

  function heroImage() {
    const openingTitle = [...document.querySelectorAll(".main_wrapper *")]
      .find(element => normalize(element.textContent) === "открытие");
    const openingSlide = openingTitle?.closest("li");
    const openingBackground = openingSlide ? getComputedStyle(openingSlide).backgroundImage : "";
    const openingUrl = openingBackground?.match(/url\(["']?(.*?)["']?\)/)?.[1];
    if (openingUrl) return openingUrl;
    const preferred = [...document.images].filter(img => {
      const src = img.currentSrc || img.src || "";
      const width = img.naturalWidth || img.width;
      return width >= 700 && !/logo|icon|dummy/i.test(src);
    }).sort((a, b) => (b.naturalWidth * b.naturalHeight) - (a.naturalWidth * a.naturalHeight))[0];
    if (preferred) return preferred.currentSrc || preferred.src;
    const backgrounds = [...document.querySelectorAll("[style*='background']")].map(el => getComputedStyle(el).backgroundImage).filter(value => value && value !== "none");
    return backgrounds[0]?.match(/url\(["']?(.*?)["']?\)/)?.[1] || "";
  }

  function getProducts(limit = 5) {
    const seen = new Set();
    const result = [];
    for (const img of [...document.images]) {
      if (result.length >= limit) break;
      const src = img.currentSrc || img.src || "";
      const missingImage = !src || missingImagePattern.test(src);
      if ((!missingImage && /logo|icon|banner|slider/i.test(src)) || (!missingImage && img.naturalWidth && img.naturalWidth < 130)) continue;
      const anchor = img.closest("a[href]");
      if (!anchor || seen.has(anchor.href)) continue;
      const card = anchor.closest("li, article, [class*='product'], [class*='item']") || anchor.parentElement;
      const raw = card?.textContent?.replace(/\s+/g, " ").trim() || anchor.textContent.trim();
      const price = raw.match(/(?:от\s*)?[\d\s]+(?:[,.]\d+)?\s*₽/i)?.[0] || raw.match(/(?:от\s*)?[\d\s]+(?:[,.]\d+)?\s*руб/i)?.[0] || "";
      const titleCandidate = [...(card?.querySelectorAll("a[href],h2,h3,h4") || [])]
        .map(el => el.textContent.replace(/\s+/g, " ").trim())
        .find(text => text.length >= 4 && text.length <= 90 && !/купить|корзин|подробнее/i.test(text));
      const title = titleCandidate || img.alt?.trim();
      if (!title || !price) continue;
      seen.add(anchor.href);
      result.push({ href: anchor.href, image: missingImage ? productPlaceholder : src, title, price });
    }
    return result;
  }

  function logoMark() {
    return '<svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true"><rect x="1" y="1" width="62" height="62" rx="17" fill="#fff"/><path d="M10.5 17.2c15.1.1 25 7.3 28.8 22.4-11.7 1.7-21.5-2.6-26-10.3-2-3.5-3-7.5-2.8-12.1Z" fill="#69d400"/><path d="M53.7 17.5c-11.8.5-20.7 6.8-24.1 22.2 10.5 1.2 18.4-3.2 22-11.1 1.7-3.7 2.4-7.4 2.1-11.1Z" fill="#071a13"/><circle cx="29.9" cy="37.7" r="4.8" fill="#fff"/></svg>';
  }

  // Shop-Script's public search route is stable. Reading form.action from the
  // hidden Site theme returned /site/ on the preview domain and broke search.
  const searchAction = "/search/";
  const searchName = "query";

  function correctKeyboardLayout(value) {
    const source = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
    const target = "йцукенгшщзхъфывапролджэячсмитьбюё";
    if (!/[a-z\[\];',.`]/i.test(value) || /[а-яё]/i.test(value)) return value;
    // Keep normal Latin cultivar names intact. Obvious wrong-layout strings
    // either contain keyboard punctuation or have no Latin vowels.
    if (!/[\[\];',.`]/.test(value) && /[aeiouy]/i.test(value)) return value;
    return [...value].map(character => {
      const lower = character.toLowerCase();
      const index = source.indexOf(lower);
      if (index < 0) return character;
      const replacement = target[index];
      return character === character.toUpperCase() ? replacement.toUpperCase() : replacement;
    }).join("");
  }

  function keyboardLayoutCandidate(value) {
    const source = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
    const target = "йцукенгшщзхъфывапролджэячсмитьбюё";
    if (!/[a-z\[\];',.`]/i.test(value) || /[а-яё]/i.test(value)) return value;
    return [...value].map(character => {
      const lower = character.toLowerCase();
      const index = source.indexOf(lower);
      if (index < 0) return character;
      const replacement = target[index];
      return character === character.toUpperCase() ? replacement.toUpperCase() : replacement;
    }).join("");
  }

  const categories = [
    ["Лиственные деревья", "assets/categories/deciduous-trees.png"],
    ["Хвойные растения", "assets/categories/conifers.png"],
    ["Кустарники", "assets/categories/shrubs.png"],
    ["Многолетники", "assets/categories/perennials.png"],
    ["Декоративные злаки", "assets/categories/ornamental-grasses.png"]
  ].map(([label, image]) => findCategory(label, image));
  categories.push({
    label: "Организация мероприятий",
    href: "https://deksad.ru/",
    image: assetUrl("assets/categories/event-organization.png"),
    external: true
  });
  const products = isHome ? getProducts() : [];
  const seasonNames = ["winter", "spring", "summer", "autumn"];
  const month = new Date().getMonth();
  const calendarSeason = month === 11 || month <= 1
    ? "winter"
    : month <= 4
      ? "spring"
      : month <= 7
        ? "summer"
        : "autumn";
  const requestedSeason = new URLSearchParams(location.search).get("of_season");
  const heroSeason = seasonNames.includes(requestedSeason) ? requestedSeason : calendarSeason;
  const hero = assetUrl(`assets/marketplace-hero-${heroSeason}.jpg`);
  const catalogHref = findLink(["Торговая площадка"], "/category/market/");
  const allCategoriesHref = "/category/market/plants/";
  const links = {
    greenery: findLink(["Озеленение", "Каталог растений"], catalogHref),
    improvement: findLink(["Благоустройство"], "/"),
    marketplace: findLink(["Торговая площадка"], "/"),
    housing: findLink(["Озеленение ЖК"], "/"),
    // A separate nurseries route does not exist yet. The marketplace is the
    // live directory of nursery offers, so this link must never fall back to /.
    nurseries: "/market/",
    landscape: findLink(["Ландшафтный дизайн"], "/"),
    care: findLink(["Уход и материалы"], "/"),
    sale: findLink(["Акции", "Наши специальные предложения"], "/"),
    blog: findLink(["Блог"], "/blog/"),
    about: findLink(["О проекте", "О компании"], "/about/"),
    favorites: findLink(["Избранное"], "/"),
    cart: findLink(["Корзина"], "/order/"),
    account: findLink(["Аккаунт", "Личный кабинет", "Войти"], "/my/"),
    events: "https://deksad.ru/"
  };
  const legal = {
    privacy: "https://onlyflora.webasyst.cloud/site/legal/personal-data-policy/",
    consent: "https://onlyflora.webasyst.cloud/site/legal/personal-data-consent/",
    cookies: "https://onlyflora.webasyst.cloud/site/legal/cookie-policy/",
    advertising: "https://onlyflora.webasyst.cloud/site/legal/advertising-consent/"
  };

  const categoryCards = categories.map(item => `
    <a class="of-category-card" href="${escapeHtml(item.href)}"${item.external ? ' target="_blank" rel="noopener noreferrer"' : ""}>
      <img class="of-card-image" src="${escapeHtml(item.image)}" alt="${escapeHtml(item.label)}" loading="eager" fetchpriority="high" decoding="async">
      <span class="of-category-title">${escapeHtml(item.label)}</span>
    </a>`).join("");

  const productCards = products.map(item => `
    <a class="of-product-card" href="${escapeHtml(item.href)}">
      <img class="of-card-image" src="${escapeHtml(item.image)}" alt="" loading="lazy">
      <span class="of-product-heart" aria-hidden="true">♡</span>
      <span class="of-product-title">${escapeHtml(item.title)}</span>
      <span class="of-product-price">${escapeHtml(item.price)}</span>
    </a>`).join("");

  const root = document.createElement("div");
  root.id = "onlyflora-modern-home";
  if (!isHome) root.className = "of-modern-inner";
  root.innerHTML = `
    <div class="of-shell">
      <header class="of-topbar">
        <a class="of-brand" href="/" aria-label="OnlyFlora — главная"><span class="of-brand-mark">${logoMark()}</span><span class="of-brand-copy"><span class="of-brand-word">Only<span>Flora</span></span><small>Бедный не имеет тени</small></span></a>
        <form class="of-search" action="${escapeHtml(searchAction)}" method="get"><input type="search" name="${escapeHtml(searchName)}" placeholder="Найти растение или товар" aria-label="Поиск растений и товаров" autocomplete="off" required><button type="submit" aria-label="Найти"></button><div class="of-live-result" aria-live="polite" hidden></div></form>
        <a class="of-location" href="#" aria-label="Регион: Москва">Москва⌄</a>
        <nav class="of-actions" aria-label="Личный раздел">
          <a class="of-action of-action-favorites" href="${escapeHtml(links.favorites)}"><span class="of-action-icon">♡</span><span>Избранное</span></a>
          <a class="of-action of-action-cart" href="${escapeHtml(links.cart)}" aria-label="Корзина"><span class="of-action-icon" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M3 4h2l1.7 10.1a2 2 0 0 0 2 1.7h7.8a2 2 0 0 0 1.9-1.4L21 7H6.1M9 20h.01M17 20h.01"/></svg></span><span>Корзина</span><b class="of-cart-count" hidden>0</b></a>
          <a class="of-action of-action-account" href="${escapeHtml(links.account)}"><span class="of-action-icon">♙</span><span>Аккаунт</span></a>
        </nav>
      </header>
      <div class="of-nav-wrap">
        <nav class="of-nav" aria-label="Основное меню">
          <a href="${escapeHtml(links.improvement)}">Благоустройство</a>
          <a href="${escapeHtml(links.marketplace)}">Торговая площадка</a>
          <a href="${escapeHtml(links.housing)}">Озеленение ЖК</a>
          <a href="${escapeHtml(links.landscape)}">Ландшафтный дизайн</a>
          <a href="${escapeHtml(links.care)}">Уход и материалы</a>
          <a href="${escapeHtml(links.nurseries)}">Питомники</a>
          <a href="${escapeHtml(links.events)}" target="_blank" rel="noopener noreferrer">Организация мероприятий</a>
          <a href="${escapeHtml(links.sale)}">Акции</a>
          <a href="${escapeHtml(links.blog)}">Блог</a>
          <a href="${escapeHtml(links.about)}">О проекте</a>
          <span class="of-preview-badge">Only Test — предпросмотр</span>
        </nav>
      </div>
      ${isMarketplace ? `
      <section class="of-hero of-marketplace-hero" data-of-season="${heroSeason}"${hero ? ` style="--of-hero-image:url('${escapeHtml(hero)}')"` : ""}>
        <div class="of-hero-copy"><h1>Торговая площадка</h1><p>Предложения питомников и садовых центров со всей России</p></div>
      </section>
      <button class="of-market-picker" type="button" data-of-open-egor aria-haspopup="dialog">
        <span class="of-market-picker-icon" aria-hidden="true">${logoMark()}</span>
        <span class="of-market-picker-copy"><strong>Подбор растений</strong><small>Егор Григорьевич подберёт реальные предложения питомников</small></span>
        <span class="of-market-picker-action">Начать подбор →</span>
      </button>
      ` : ""}
      ${isHome ? `
      <section class="of-hero" data-of-season="${heroSeason}"${hero ? ` style="--of-hero-image:url('${escapeHtml(hero)}')"` : ""}>
        <div class="of-hero-copy"><h1>Торговая площадка</h1><p>Предложения питомников и садовых центров со всей России</p><a class="of-primary" href="${escapeHtml(links.marketplace)}">Открыть торговую площадку</a></div>
      </section>
      <section class="of-benefits" aria-label="Преимущества OnlyFlora">
        <div class="of-benefit"><span class="of-benefit-icon">♧</span><span><strong>50+ садовых центров</strong>в одном каталоге</span></div>
        <div class="of-benefit"><span class="of-benefit-icon">▣</span><span><strong>Доставка</strong>по всей России</span></div>
        <div class="of-benefit"><span class="of-benefit-icon">♢</span><span><strong>Проверенные</strong>питомники</span></div>
        <div class="of-benefit"><span class="of-benefit-icon">♧</span><span><strong>Растения</strong>для любого проекта</span></div>
      </section>
      <section class="of-section">
        <div class="of-section-head"><h2>Категории</h2><a class="of-section-link" href="${escapeHtml(allCategoriesHref)}">Смотреть все →</a></div>
        <div class="of-category-grid">${categoryCards}</div>
      </section>
      ${products.length ? `<section class="of-section"><div class="of-section-head"><h2>Популярные растения</h2><a class="of-section-link" href="${escapeHtml(links.marketplace)}">В каталог →</a></div><div class="of-product-grid">${productCards}</div></section>` : ""}
      <footer class="of-footer">
        <div class="of-footer-brand">Only<span>Flora</span><small>Бедный не имеет тени</small></div>
        <nav aria-label="Юридическая информация">
          <a href="${legal.privacy}">Политика конфиденциальности</a>
          <a href="${legal.consent}">Согласие на обработку персональных данных</a>
          <a href="${legal.cookies}">Политика использования cookie</a>
          <a href="${legal.advertising}">Согласие на рекламные сообщения</a>
        </nav>
        <a class="of-footer-mail" href="mailto:agro@onlyflora.ru">agro@onlyflora.ru</a>
      </footer>
      ` : ""}
    </div>`;

  oldBody.prepend(root);
  oldBody.classList.add(isHome ? "of-modern-active" : "of-modern-header-active");

  const cartCountBadge = root.querySelector(".of-cart-count");
  let visibleCartCount = 0;
  let cartToastTimer = 0;

  function readLegacyCartCount() {
    const counters = [...oldBody.querySelectorAll(".cart_count, .cart-count, [data-cart-count]")]
      .filter(counter => !root.contains(counter));
    for (const counter of counters) {
      const raw = counter.getAttribute("data-cart-count") || counter.textContent || "";
      const match = raw.match(/\d+/);
      if (match) return Number(match[0]);
    }
    return 0;
  }

  function showCartToast() {
    let toast = root.querySelector(".of-cart-toast");
    if (!(toast instanceof HTMLAnchorElement)) {
      toast = document.createElement("a");
      toast.className = "of-cart-toast";
      toast.href = links.cart;
      toast.innerHTML = "<span>Товар добавлен</span><strong>Открыть корзину →</strong>";
      root.append(toast);
    }
    toast.classList.add("is-visible");
    window.clearTimeout(cartToastTimer);
    cartToastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 3800);
  }

  function syncCartCount(notify = false) {
    const nextCount = readLegacyCartCount();
    if (cartCountBadge instanceof HTMLElement) {
      cartCountBadge.textContent = String(nextCount);
      cartCountBadge.hidden = nextCount < 1;
    }
    if (notify && nextCount > visibleCartCount) showCartToast();
    visibleCartCount = nextCount;
  }

  syncCartCount();
  const cartObserver = new MutationObserver(mutations => {
    const changed = mutations.some(mutation => {
      if (root.contains(mutation.target)) return false;
      const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      return Boolean(target?.closest(".cart, .cart-summary, .cart_panel_holder, #cart-form, form.purchase"));
    });
    if (changed) syncCartCount(true);
  });
  cartObserver.observe(oldBody, { childList: true, subtree: true, characterData: true });

  const parallaxHeroes = [...root.querySelectorAll(".of-hero")];
  if (parallaxHeroes.length && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    let parallaxFrame = 0;
    const updateHeroParallax = () => {
      parallaxFrame = 0;
      const viewportCenter = innerHeight / 2;
      for (const heroElement of parallaxHeroes) {
        const bounds = heroElement.getBoundingClientRect();
        if (bounds.bottom < -80 || bounds.top > innerHeight + 80) continue;
        const distance = bounds.top + bounds.height / 2 - viewportCenter;
        const offset = Math.max(-44, Math.min(44, distance * -.09));
        heroElement.style.setProperty("--of-parallax-y", `${offset.toFixed(1)}px`);
      }
    };
    const requestHeroParallax = () => {
      if (!parallaxFrame) parallaxFrame = requestAnimationFrame(updateHeroParallax);
    };
    addEventListener("scroll", requestHeroParallax, { passive: true });
    addEventListener("resize", requestHeroParallax, { passive: true });
    updateHeroParallax();
  }

  root.querySelectorAll("[data-of-open-egor]").forEach(link => {
    link.addEventListener("click", event => {
      event.preventDefault();
      document.dispatchEvent(new CustomEvent("onlyflora:open-egor"));
    });
  });

  const searchForm = root.querySelector(".of-search");
  const searchInput = searchForm?.elements.namedItem(searchName);
  const searchResult = searchForm?.querySelector(".of-live-result");
  let searchTimer = 0;
  let searchSequence = 0;

  function hideLiveSearch() {
    if (!(searchResult instanceof HTMLElement)) return;
    searchResult.hidden = true;
    searchResult.replaceChildren();
  }

  async function requestLiveSearch(query) {
    const url = `${searchAction}?query=${encodeURIComponent(query)}&ajax=1`;
    const response = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "X-Requested-With": "XMLHttpRequest"
      },
      body: new URLSearchParams({ query })
    });
    if (!response.ok) throw new Error("search_failed");
    return response.text();
  }

  function prepareLiveSearch() {
    if (!(searchResult instanceof HTMLElement)) return;
    for (const item of searchResult.querySelectorAll(".list-search li:not(.all-results)")) {
      const anchor = item.querySelector("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) continue;
      const image = anchor.querySelector("img");
      const details = [...anchor.children].find(child => child.querySelector?.(".pricing"));
      const title = [...(details?.children || [])]
        .find(child => !child.classList.contains("pricing"))?.textContent?.replace(/\s+/g, " ").trim()
        || image?.alt?.trim()
        || "Товар";
      const price = details?.querySelector(".price")?.textContent?.replace(/\s+/g, " ").trim()
        || details?.querySelector(".pricing")?.textContent?.replace(/\s+/g, " ").trim()
        || "";
      const cardImage = image instanceof HTMLImageElement ? image : document.createElement("img");
      if (!cardImage.src || missingImagePattern.test(cardImage.src)) cardImage.src = productPlaceholder;
      cardImage.alt = title;
      cardImage.className = "of-search-card-image";
      cardImage.loading = "eager";

      const copy = document.createElement("span");
      copy.className = "of-search-card-copy";
      const name = document.createElement("span");
      name.className = "of-search-card-title";
      name.textContent = title;
      copy.append(name);
      if (price) {
        const amount = document.createElement("span");
        amount.className = "of-search-card-price";
        amount.textContent = price;
        copy.append(amount);
      }
      anchor.className = "of-search-card";
      anchor.replaceChildren(cardImage, copy);
    }
    const allResults = searchResult.querySelector(".list-search li.all-results a[href]");
    if (allResults instanceof HTMLAnchorElement) {
      allResults.className = "of-search-all";
      allResults.textContent = "Все результаты →";
    }
  }

  async function updateLiveSearch() {
    if (!(searchInput instanceof HTMLInputElement) || !(searchResult instanceof HTMLElement)) return;
    const raw = searchInput.value.trim();
    if (raw.length < 3) return hideLiveSearch();
    const sequence = ++searchSequence;
    const converted = keyboardLayoutCandidate(raw);
    try {
      let html = await requestLiveSearch(converted);
      let usedQuery = converted;
      if (!/<li\b/i.test(html) && converted !== raw) {
        html = await requestLiveSearch(raw);
        usedQuery = raw;
      }
      if (sequence !== searchSequence || searchInput.value.trim() !== raw) return;
      if (usedQuery !== raw && /<li\b/i.test(html)) searchInput.value = usedQuery;
      searchResult.innerHTML = html;
      prepareLiveSearch();
      searchResult.hidden = !/<li\b/i.test(html);
    } catch {
      if (sequence === searchSequence) hideLiveSearch();
    }
  }

  if (searchInput instanceof HTMLInputElement) {
    searchInput.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(updateLiveSearch, 220);
    });
    searchInput.addEventListener("focus", () => {
      if (searchResult instanceof HTMLElement && searchResult.querySelector("li")) searchResult.hidden = false;
    });
    searchInput.addEventListener("keydown", event => {
      if (event.key === "Escape") hideLiveSearch();
    });
  }
  document.addEventListener("pointerdown", event => {
    if (searchForm && !searchForm.contains(event.target)) hideLiveSearch();
  });
  searchForm?.addEventListener("submit", () => {
    if (searchInput instanceof HTMLInputElement) searchInput.value = correctKeyboardLayout(searchInput.value.trim());
  });

  document.dispatchEvent(new CustomEvent("onlyflora:modern-ready"));
})();
