package ru.onlyflora.mobile;
import java.util.*;
import java.util.regex.Pattern;

/** Search and category image resolution; independent from Android UI. */
public final class CatalogRules {
    private static final Map<String,String> GENUS = new LinkedHashMap<>();
    private static final Map<String,String> GROUP = new LinkedHashMap<>();
    public static final String PLACEHOLDER="https://app.onlyflora.ru/assets/product-placeholder.webp";
    static {
        register("ель|ели|picea", "https://onlyflora.ru/wa-data/public/shop/img/eli.png");
        register("туя|туи|thuja", "https://onlyflora.ru/wa-data/public/shop/img/khvoynye.png");
        register("сосна|сосны|pinus", "https://onlyflora.ru/wa-data/public/shop/img/sosna.png");
        register("можжевельник|можжевельники|juniperus", "https://onlyflora.ru/wa-data/public/shop/img/mozhzhevelnik.png");
        register("лиственница|лиственницы|larix", "https://onlyflora.ru/wa-data/public/shop/img/chatgpt-image-21-sent.-2026-g.-07_17_23.png");
        register("пихта|пихты|abies", "https://onlyflora.ru/wa-data/public/shop/img/devochka-obnimaet-tsvetushchuyu-pikhtu.png");
        register("тис|тисы|taxus", "https://onlyflora.ru/wa-data/public/shop/img/khvoynye.png");
        register("береза|березы|betula", "https://onlyflora.ru/wa-data/public/shop/img/beryoza.png");
        register("вяз|вязы|ulmus", "https://onlyflora.ru/wa-data/public/shop/img/vyaz.png");
        register("дуб|дубы|quercus", "https://onlyflora.ru/wa-data/public/shop/img/dub.png");
        register("ива|ивы|salix", "https://onlyflora.ru/wa-data/public/shop/img/iva.png");
        register("клен|клены|acer", "https://onlyflora.ru/wa-data/public/shop/img/klyon.png");
        register("липа|липы|tilia", "https://onlyflora.ru/wa-data/public/shop/img/lipa.png");
        register("рябина|рябины|sorbus", "https://onlyflora.ru/wa-data/public/shop/img/ryabiny.png");
        register("тополь|тополя|populus", "https://onlyflora.ru/wa-data/public/shop/img/topol.png");
        register("черемуха|черемухи|padus", "https://onlyflora.ru/wa-data/public/shop/img/cheryomukha.png");
        register("ясень|ясени|fraxinus", "https://onlyflora.ru/wa-data/public/shop/img/yasen.png");
        register("яблоня|яблони|malus", "https://onlyflora.ru/wa-data/public/shop/img/dekorativnye-yabloni.png");
        register("барбарис|барбарисы|berberis", "https://onlyflora.ru/wa-data/public/shop/img/barbarisy.png");
        register("бересклет|бересклеты|euonymus", "https://onlyflora.ru/wa-data/public/shop/img/beresklet.png");
        register("боярышник|боярышники|crataegus", "https://onlyflora.ru/wa-data/public/shop/img/boyaryshnik.png");
        register("вейгела|вейгелы|weigela", "https://onlyflora.ru/wa-data/public/shop/img/veygela.png");
        register("гортензия|гортензии|hydrangea", "https://onlyflora.ru/wa-data/public/shop/img/gortenziya.png");
        register("астильба|астильбы|astilbe", "https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/84-9b42515966e3.webp");
        register("астра|астры|aster|symphyotrichum", "https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/85-11331a71e3be.webp");
        register("гейхера|гейхеры|heuchera", "https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/86-0d894bdedd4b.webp");
        register("герань|герани|geranium", "https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/87-d89efa2f5485.webp");
        register("ирис|ирисы|iris", "https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/88-3f9c4a99f8cf.webp");
        register("котовник|котовники|nepeta", "https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/89-e85284f1cf9e.webp");
        register("лилейник|лилейники|hemerocallis", "https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/90-2122ee860fe4.webp");
        register("пион|пионы|paeonia", "https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/91-11590efcae07.webp");
        register("шалфей|шалфеи|salvia", "https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/92-cb844492d689.webp");
        register("эхинацея|эхинацеи|echinacea", "https://onlyflora.ru/wa-data/public/shop/img/mnogoletniki.png");
        register("папоротник|папоротники|dryopteris", "https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/94-aa85ecf29374.webp");
        register("хоста|хосты|hosta|флокс|флоксы|phlox|рудбекия|рудбекии|дельфиниум|дельфиниумы", "https://orumberi-onlyflora-bridge-4b6b.twc1.net/category-images/95-acbdf02f5be5.webp");
        register("роза|розы|rosa", "https://onlyflora.ru/wa-data/public/shop/img/rozy.png");
        register("бакопа|бегония|вербена|петуния", "");
        register("декоративная яблоня", "https://onlyflora.ru/wa-data/public/shop/img/dekorativnye-yabloni.png");
        register("дерен|дерены|cornus", "https://onlyflora.ru/wa-data/public/shop/img/dyoren.png");
        register("жимолость|жимолости|lonicera", "https://onlyflora.ru/wa-data/public/shop/img/zhimolost.png");
        register("калина|калины|viburnum", "https://onlyflora.ru/wa-data/public/shop/img/kalina.png");
        register("кизильник|кизильники|cotoneaster", "https://onlyflora.ru/wa-data/public/shop/img/kizilnik.png");
        register("лапчатка|лапчатки|potentilla", "https://onlyflora.ru/wa-data/public/shop/img/lapchatka.png");
        register("пузыреплодник|пузыреплодники|physocarpus", "https://onlyflora.ru/wa-data/public/shop/img/puzyreplodnik.png");
        register("сирень|сирени|syringa", "https://onlyflora.ru/wa-data/public/shop/img/siren.png");
        register("спирея|спиреи|spiraea", "https://onlyflora.ru/wa-data/public/shop/img/spireya.png");
        register("чубушник|чубушники|philadelphus", "https://onlyflora.ru/wa-data/public/shop/img/chubushnik.png");
    }
    private static void register(String names,String picture) {
        String[] words=names.split("\\|");
        for(String word:words){GENUS.put(word,words[0]);GROUP.put(word,picture);}
    }
    public static String key(String s) {
        return (s==null?"":s).toLowerCase(Locale.ROOT).replace('ё','е').replaceAll("[^\\p{L}\\p{N}]+"," ").trim();
    }
    /** Exact canonical aliases only: never assign one nursery's brand to another. */
    public static String nurseryLogoKey(String name) {
        String n=key(name).replaceFirst("^питомник (растений )?", "");
        switch(n){
            case "садовый лабиринт": return "labyrinth";
            case "империал гарден": case "imperial garden": case "imperial garden by riviera": return "imperial";
            case "савватеевых": return "savv";
            case "ниваки": return "nivaki";
            case "артгрин": case "арт грин": case "artgreen": case "art green": return "artgreen";
            case "green star garden": return "greenstar";
            case "бизнес цветок": return "business";
            case "венев": return "venev";
            case "грин шоп": case "green shop": case "green shops": return "green-shop";
            case "дикие травы": return "grasses";
            case "жабки": return "zhabki";
            case "корни": return "korni";
            case "лесопарк стеклянный": return "lesopark";
            case "малахит": return "malahit";
            case "многолета": return "mnogoleta";
            case "никитенко": case "фабрика растений никитенко": return "nikitenko";
            case "влада ковальчука": return "vlada";
            case "поиск": return "poisk";
            case "рождествено": case "roplant": return "roplant";
            case "рябинины": case "рябининых": return "ryabinina";
            case "сезоны": return "seasons";
            case "цветочный вагончик": return "wagon";
            case "челси гарден": case "chelsea garden": return "chelsea";
            case "южный": case "пдк южный": return "south";
            case "ярус": return "yarus";
            case "паер": case "паер плюс": case "paer": case "paer plus": return "paer";
            case "каверино": case "каверино плантс": case "kaverino": case "kaverino plants": return "kaverino";
            default: return "";
        }
    }
    public static String nurseryInitials(String name) {
        String n=key(name).replaceFirst("^питомник (растений )?", "");
        StringBuilder initials=new StringBuilder();
        for(String word:n.split(" "))if(!word.isEmpty()&&initials.length()<2)initials.append(word.charAt(0));
        return initials.length()==0?"П":initials.toString().toUpperCase(Locale.ROOT);
    }
    private static String first(String s) {
        String[] t=key(s).split(" ");
        int i=0;
        while(i<t.length-1 && Arrays.asList("многолетние","многолетник","многолетники","декоративная","декоративный","растение","саженец").contains(t[i])) i++;
        return t[i];
    }
    public static boolean matches(String query,String name) {
        String q=key(query), n=key(name);if(q.isEmpty())return true;
        if(n.isEmpty())return false;
        String[] queryWords=q.split(" "), words=n.split(" ");
        String genus=GENUS.get(queryWords[0]);
        if(genus!=null && !genus.equals(GENUS.get(first(name))))return false;
        for(int j=genus==null?0:1;j<queryWords.length;j++){
            String term=queryWords[j]; boolean found=false;
            for(String word:words)if(word.equals(term)||(term.length()>=3&&word.startsWith(term))){found=true;break;}
            if(!found)return false;
        }
        return true;
    }
    public static String categoryImage(String name) {
        String picture=GROUP.get(first(name));
        return picture==null||picture.isEmpty()?PLACEHOLDER:picture;
    }
    public static boolean productPhoto(String url) {
        String s=url==null?"":url.toLowerCase(Locale.ROOT);
        return s.matches("https://(?:onlyflora\\.ru|onlyflora\\.webasyst\\.cloud)/wa-data/public/shop/products/.*")&&!Pattern.compile("dummy|placeholder|missing|no[-_ ]?image|blank\\.png").matcher(s).find();
    }
    public static boolean realId(String id){return id!=null&&id.matches("[1-9][0-9]*");}
    public static boolean sameName(String a,String b){return key(a).equals(key(b));}
    public static boolean matchesOffer(String[] filters,String[] values,int limit){
        for(int i=0;i<limit;i++)if(!filters[i].isEmpty()&&!filters[i].equals(values[i]))return false;
        return true;
    }
    public static int remainingStock(int stock,int inCart){return Math.max(0,Math.min(999,stock)-inCart);}
    /** A cart line must retain the exact product/SKU, valid price and sufficient live stock. Null stock is not a confirmed quantity. */
    public static boolean exactSku(String productId,String skuId,String liveProductId,String liveSkuId){
        return realId(productId)&&realId(skuId)&&productId.equals(liveProductId)&&skuId.equals(liveSkuId);
    }
    public static String cartStockIssue(long unitPrice,Integer stock,int quantity){
        if(unitPrice<=0)return "Цена недоступна";
        if(quantity<1||quantity>999)return "Некорректное количество";
        if(stock!=null&&stock<quantity)return stock<=0?"Нет в наличии":"Доступно только "+stock+" шт.";
        return "";
    }
    public static boolean exactPlanCandidate(String requested,String offered,String productId,String skuId,long price,Integer stock){
        return sameName(requested,offered)&&!key(requested).isEmpty()&&realId(productId)&&realId(skuId)&&price>0&&stock!=null&&stock>0;
    }
    // Same calendar mapping as the live OnlyFlora theme (December–February).
    public static String marketplaceSeason(int month){
        if(month<1||month>12)throw new IllegalArgumentException("Invalid month");
        return month==12||month<=2?"winter":month<=5?"spring":month<=8?"summer":"autumn";
    }
    public static int imageSample(int width,int height,int maxEdge){
        int n=1;while(width/n>maxEdge||height/n>maxEdge)n*=2;return n;
    }
    public static boolean suggestionMatches(String query,String name){
        String q=key(query),n=key(name);return q.length()>=2&&(n.startsWith(q)||matches(q,n));
    }
}
