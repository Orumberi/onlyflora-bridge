package ru.onlyflora.mobile;
import java.nio.file.*;
import java.util.*;
public class CatalogRulesTest {
    static void require(boolean ok,String name){if(!ok)throw new AssertionError(name);}
    public static void main(String[] args)throws Exception{
        require(CatalogRules.nurseryLogoKey("Питомник «КОРНИ»").equals("korni"),"nursery name alias");
        require(CatalogRules.nurseryLogoKey("Садовый Лабиринт").equals("labyrinth"),"original labyrinth logo");
        require(CatalogRules.nurseryLogoKey("Грин шоп").equals("green-shop"),"existing shop logo");
        require(CatalogRules.nurseryLogoKey("Грин Про").isEmpty(),"no wrong green shop logo");
        require(CatalogRules.nurseryLogoKey("Питомник Савватеевых").equals("savv"),"savvateev logo");
        require(CatalogRules.nurseryInitials("Питомник «КОРНИ»").equals("К"),"no quote initials");
        require(CatalogRules.nurseryLogoKey("Империал Гарден").equals("imperial"),"Imperial Garden Russian alias");
        require(CatalogRules.nurseryLogoKey("Imperial Garden by Riviera").equals("imperial"),"Imperial Garden brand alias");
        require(CatalogRules.nurseryLogoKey("Паер+").equals("paer"),"Paer official logo");
        require(CatalogRules.nurseryLogoKey("Каверино").equals("kaverino"),"Kaverino official logo");
        require(CatalogRules.nurseryLogoKey("АлиСад").isEmpty(),"no unverified logo");
        String spruce="Ель колючая 'Blue Diamond'";
        require(CatalogRules.matches("ель",spruce),"spruce");
        require(CatalogRules.matches("ели",spruce),"plural");
        require(CatalogRules.matches("ель", "Picea abies"),"Latin spruce");
        require(!CatalogRules.matches("ель","Астра новобельгийская 'Blaue Lagune'"),"aster false positive");
        require(!CatalogRules.matches("ель","Бакопа раскидистая (ампельная)"),"bacopa false positive");
        require(!CatalogRules.matches("ель","Береза карельская"),"birch false positive");
        require(!CatalogRules.matches("ель","Бегония клубневая (ампельная)"),"begonia false positive");
        require(!CatalogRules.matches("ель","Вербена гибридная (ампельная)"),"verbena false positive");
        require(CatalogRules.matches("туя даника","Туя западная Даника"),"cultivar search");
        require(CatalogRules.matches("спирея","Спирея японская"),"spiraea");
        require(CatalogRules.matches("клён","Клен Гиннала"),"yo");
        require(CatalogRules.matches("астильба", "Многолетние Астильба Арендса Диамант"),"prefixed astilbe");
        require(CatalogRules.sameName("Астильба Арендса 'Вижн ин Пинк'","Астильба Арендса Вижн ин Пинк"),"exact name punctuation");
        String pic=CatalogRules.categoryImage(spruce);
        require(pic.endsWith("/eli.png"),"approved spruce art");
        require(CatalogRules.categoryImage("Астильба Арендса Вижн ин Пинк").contains("/84-9b42515966e3.webp"),"approved astilbe art");
        require(CatalogRules.categoryImage("Бакопа раскидистая (ампельная)").equals(CatalogRules.PLACEHOLDER),"neutral unknown");
        require(!CatalogRules.categoryImage("Астра новобельгийская").equals(pic),"aster image");
        require(!CatalogRules.categoryImage("Береза карельская").equals(pic),"birch image");
        require(!CatalogRules.productPhoto("https://onlyflora.ru/wa-data/public/shop/themes/onlytest/img/dummy48.png"),"dummy");
        require(CatalogRules.productPhoto("https://onlyflora.ru/wa-data/public/shop/products/38/23138/images/178/178.200x0.png"),"real photo");
        require(CatalogRules.realId("63798")&&!CatalogRules.realId("full-1")&&!CatalogRules.realId("OF-GSH-4ADC8D572F11DB"),"real IDs");
        String[] offer={"Жабки","WRB","150–175 см"};
        require(CatalogRules.matchesOffer(new String[]{"Жабки","WRB",""},offer,3),"matched offer");
        require(!CatalogRules.matchesOffer(new String[]{"Жабки","C3",""},offer,3),"container mismatch");
        require(CatalogRules.matchesOffer(new String[]{"Жабки","C3",""},offer,1),"cascade choices");
        require(!CatalogRules.matchesOffer(new String[]{"Корни","",""},offer,3),"nursery mismatch");
        require(CatalogRules.remainingStock(3,2)==1&&CatalogRules.remainingStock(3,3)==0&&CatalogRules.remainingStock(1200,1)==998,"quantity limits");
        String[] seasons={"winter","winter","spring","spring","spring","summer","summer","summer","autumn","autumn","autumn","winter"};
        for(int m=1;m<=12;m++)require(CatalogRules.marketplaceSeason(m).equals(seasons[m-1]),"marketplace season month "+m);
        require(CatalogRules.imageSample(1672,941,2400)==1,"hero original resolution");
        require(CatalogRules.imageSample(1200,675,1000)==2,"thumbnail memory bound");
        require(CatalogRules.suggestionMatches("кл","Клён Гиннала"),"two-letter suggestions");
        require(CatalogRules.suggestionMatches("клен","Клён Гиннала"),"yo suggestions");
        require(!CatalogRules.suggestionMatches("ель","Бегония клубневая (ампельная)"),"no substring suggestion");
        List<String> names=Files.readAllLines(Paths.get(args[0]));require(names.size()>1000,"live index size");
        int old=0,good=0;
        for(String name:names){if(CatalogRules.key(name).contains("ель"))old++;if(CatalogRules.matches("ель",name)){good++;require(CatalogRules.categoryImage(name).endsWith("/eli.png"),"wrong spruce image: "+name);}}
        require(good>0&&old>good,"regression scan");
        System.out.println("Catalog regression PASS: scanned "+names.size()+", substring hits "+old+", spruce matches "+good);
    }
}
