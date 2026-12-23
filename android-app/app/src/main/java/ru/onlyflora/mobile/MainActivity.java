package ru.onlyflora.mobile;

import android.app.*;
import android.content.*;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.text.InputType;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import org.json.*;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.text.NumberFormat;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Pattern;

/** Native Android preview. No browser view or embedded HTML rendering. */
public class MainActivity extends Activity {
    private static final String APP="https://app.onlyflora.ru", SHOP="https://onlyflora.ru",
        API="https://orumberi-onlyflora-bridge-4b6b.twc1.net";
    private static final int GREEN=0xff075b36, INK=0xff153e30, MUTED=0xff536c61, BG=0xffeff8f2, WHITE=0xffffffff;
    private static final Locale RU=new Locale("ru","RU");
    private final ExecutorService io=Executors.newFixedThreadPool(3), images=Executors.newFixedThreadPool(3);
    private final android.util.LruCache<String,Bitmap> bitmaps=new android.util.LruCache<String,Bitmap>(12*1024*1024){
        @Override protected int sizeOf(String k,Bitmap b){return b.getByteCount();}
    };
    private LinearLayout root, body, nav; private ScrollView scroll; private int epoch=0;
    private String screen="home", lastQuery=""; private JSONArray catalog, cart=new JSONArray(); private JSONObject plan;
    private Uri selectedImage; private TextView attachmentLabel; private String lastText="";
    private boolean ordering=false;
    private final String[][] categories={
        {"Лиственные деревья","берёза|вяз|дуб|ива|клён|липа|рябина|тополь|черёмуха|ясень|декоративная яблоня","category-deciduous.webp"},
        {"Хвойные","туя|ель|сосна|можжевельник|лиственница|пихта|тис","categories/khvoynye.webp"},
        {"Лиственные кустарники","барбарис|гортензия|спирея|сирень|дёрен|вейгела|жимолость|лапчатка|пузыреплодник|чубушник","categories/kustarniki.webp"},
        {"Многолетники","астильба|гейхера|герань|хоста|котoвник|пион|флокс|папоротник|лилейник|ирис|эхинацея","category-perennials.webp"},
        {"Декоративные злаки","мискантус|овсяница|молиния|осока|вейник","category-grasses.webp"},
        {"Розы","роза","category-roses.webp"},
        {"Плодовые","яблоня|груша|слива|вишня|смородина","category-fruits.webp"},
        {"Лианы","клематис|девичий виноград|актинидия","category-euonymus.webp"},
        {"Формованные растения","шар|шпалера|штамб|зонт","category-topiary-v3.webp"},
        {"Живые изгороди","блок изгороди","category-hedges.webp"}
    };
    @Override public void onCreate(Bundle state){
        super.onCreate(state); getWindow().setStatusBarColor(GREEN);getWindow().setNavigationBarColor(GREEN);
        try{cart=new JSONArray(getPreferences(0).getString("native_cart","[]"));}catch(Exception ignored){}
        home();
    }
    private int dp(float x){return Math.round(x*getResources().getDisplayMetrics().density);}
    private GradientDrawable box(int color,int radius){GradientDrawable b=new GradientDrawable();b.setColor(color);b.setCornerRadius(dp(radius));return b;}
    private TextView text(String value,int sp,int color,boolean bold){
        TextView t=new TextView(this);t.setText(value);t.setTextSize(sp);t.setTextColor(color);if(bold)t.setTypeface(null,Typeface.BOLD);return t;
    }
    private LinearLayout vertical(){LinearLayout v=new LinearLayout(this);v.setOrientation(LinearLayout.VERTICAL);return v;}
    private void pad(LinearLayout v,int n){v.setPadding(dp(n),dp(n),dp(n),dp(n));}
    private void add(LinearLayout to,View v){LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=dp(10);to.addView(v,lp);}
    private LinearLayout card(LinearLayout into){LinearLayout v=vertical();pad(v,15);v.setBackground(box(WHITE,17));add(into,v);return v;}
    private Button btn(String label,Runnable action){Button b=new Button(this);b.setText(label);b.setTextSize(15);b.setAllCaps(false);b.setTextColor(WHITE);b.setBackgroundTintList(ColorStateList.valueOf(GREEN));b.setOnClickListener(v->action.run());return b;}
    private void heading(LinearLayout into,String label){add(into,text(label,24,INK,true));}
    private void note(LinearLayout into,String label){add(into,text(label,14,MUTED,false));}
    private EditText field(LinearLayout into,String hint,int kind){EditText e=new EditText(this);e.setHint(hint);e.setTextColor(INK);e.setInputType(kind);e.setTextSize(16);add(into,e);return e;}
    private void frame(String page,String title){
        epoch++;screen=page;root=vertical();root.setBackgroundColor(BG);
        // Keep content within real system bar and keyboard insets on Android 15/16.
        root.setOnApplyWindowInsetsListener((v,insets)->{
            if(Build.VERSION.SDK_INT>=30){android.graphics.Insets a=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());android.graphics.Insets k=insets.getInsets(WindowInsets.Type.ime());v.setPadding(a.left,a.top,a.right,Math.max(a.bottom,k.bottom));}
            else v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return insets;
        });
        TextView header=text("OnlyFlora   /   "+title,20,WHITE,true);header.setBackgroundColor(GREEN);header.setPadding(dp(18),dp(15),dp(18),dp(15));root.addView(header);
        scroll=new ScrollView(this);scroll.setFillViewport(true);body=vertical();pad(body,16);scroll.addView(body);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        nav=new LinearLayout(this);nav.setBackgroundColor(WHITE);nav.setPadding(dp(3),dp(4),dp(3),dp(4));
        navItem("Главная","home",this::home);navItem("Поиск","search",()->search(lastQuery));navItem("Подбор","egor",this::egor);
        navItem("Результат","result",this::results);navItem("Корзина ("+cartCount()+")","cart",this::showCart);root.addView(nav);
        setContentView(root);root.requestApplyInsets();
    }
    private void navItem(String name,String route,Runnable action){TextView v=text(name,12,screen.equals(route)?GREEN:MUTED,screen.equals(route));v.setGravity(Gravity.CENTER);v.setPadding(dp(1),dp(12),dp(1),dp(12));nav.addView(v,new LinearLayout.LayoutParams(0,-2,1));v.setOnClickListener(x->action.run());}
    private void toast(String s){Toast.makeText(this,s,Toast.LENGTH_LONG).show();}
    private interface Task<T>{T run()throws Exception;}
    private interface Done<T>{void accept(T result)throws Exception;}
    private <T> void async(Task<T> work,Done<T> done,LinearLayout target){
        final int requestEpoch=epoch;io.execute(()->{try{T out=work.run();runOnUiThread(()->{if(epoch!=requestEpoch||isDestroyed())return;try{done.accept(out);}catch(Exception e){failure(target,e);}});}catch(Exception e){runOnUiThread(()->{if(epoch==requestEpoch&&!isDestroyed())failure(target,e);});}});
    }
    private void failure(LinearLayout target,Exception e){String msg=e.getMessage();note(target,msg==null?"Не удалось получить данные. Попробуйте ещё раз.":msg);}
    private static byte[] read(InputStream in,int max)throws IOException{try(InputStream stream=in;ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] b=new byte[16384];int n;while((n=stream.read(b))!=-1){if(out.size()+n>max)throw new IOException("Слишком большой ответ");out.write(b,0,n);}return out.toByteArray();}}
    private String http(String url,JSONObject payload,boolean order)throws Exception{
        URL address=new URL(url);if(!"https".equals(address.getProtocol()))throw new IOException("Небезопасный адрес");
        HttpURLConnection c=(HttpURLConnection)address.openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(12000);c.setReadTimeout(35000);
        c.setRequestProperty("Accept","application/json, text/html");c.setRequestProperty("User-Agent","OnlyFloraAndroid/2.0.0");
        if(order)c.setRequestProperty("Origin",APP);
        try{if(payload!=null){c.setRequestMethod("POST");c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json; charset=utf-8");try(OutputStream out=c.getOutputStream()){out.write(payload.toString().getBytes(StandardCharsets.UTF_8));}}
            int code=c.getResponseCode();InputStream in=code>=200&&code<300?c.getInputStream():c.getErrorStream();String response=in==null?"":new String(read(in,30*1024*1024),StandardCharsets.UTF_8);
            if(code<200||code>=300){String msg="Ошибка сервера "+code;try{msg=new JSONObject(response).optString("error",msg);}catch(Exception ignored){}throw new IOException(msg);}return response;
        }finally{c.disconnect();}
    }
    private JSONObject post(String path,JSONObject data)throws Exception{return new JSONObject(http(API+path,data,false));}
    private JSONObject json(Object... pairs){JSONObject o=new JSONObject();try{for(int i=0;i<pairs.length;i+=2)o.put((String)pairs[i],pairs[i+1]);}catch(JSONException e){throw new IllegalArgumentException(e);}return o;}
    private String format(long kopecks){return NumberFormat.getNumberInstance(RU).format(kopecks/100.0)+" ₽";}
    private long price(JSONObject o){return o.optLong("priceKopecks",0);}
    private String normalize(String s){return s.toLowerCase(RU).replace('ё','е').trim();}
    private String keyboard(String s){String from="qwertyuiop[]asdfghjkl;'zxcvbnm,.`",to="йцукенгшщзхъфывапролджэячсмитьбюё";StringBuilder out=new StringBuilder();for(char c:normalize(s).toCharArray()){int i=from.indexOf(c);out.append(i<0?c:to.charAt(i));}return out.toString();}
    private String safeShop(String raw){try{URI u=URI.create(SHOP+"/").resolve(raw);if("https".equals(u.getScheme())&&"onlyflora.ru".equals(u.getHost())&&u.getPath().length()>1)return u.toString();}catch(Exception ignored){}return "";}
    private String safeImage(String raw){try{URI u=URI.create(APP+"/").resolve(raw);if("https".equals(u.getScheme())&&Arrays.asList("onlyflora.ru","app.onlyflora.ru","onlyflora.webasyst.cloud","orumberi-onlyflora-bridge-4b6b.twc1.net").contains(u.getHost()))return u.toString();}catch(Exception ignored){}return "";}
    private void image(LinearLayout in,String url,int height){String safe=safeImage(url);if(safe.isEmpty())return;ImageView view=new ImageView(this);view.setScaleType(ImageView.ScaleType.CENTER_CROP);view.setBackground(box(BG,10));LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,dp(height));lp.bottomMargin=dp(9);in.addView(view,lp);Bitmap cached=bitmaps.get(safe);if(cached!=null){view.setImageBitmap(cached);return;}
        images.execute(()->{try{HttpURLConnection c=(HttpURLConnection)new URL(safe).openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(7000);c.setReadTimeout(9000);byte[] bytes;try{bytes=read(c.getInputStream(),8*1024*1024);}finally{c.disconnect();}BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(bytes,0,bytes.length,o);if(o.outWidth<=0||o.outHeight<=0)return;int n=1;while(o.outWidth/n>1000||o.outHeight/n>1000)n*=2;o.inSampleSize=n;o.inJustDecodeBounds=false;Bitmap bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length,o);if(bitmap!=null){bitmaps.put(safe,bitmap);runOnUiThread(()->view.setImageBitmap(bitmap));}}catch(Exception ignored){}});
    }
    private void home(){frame("home","Торговая площадка");heading(body,"Растения от питомников России");note(body,"Каталог и предложения OnlyFlora");EditText input=field(body,"Найти растение",InputType.TYPE_CLASS_TEXT);add(body,btn("Найти",()->search(input.getText().toString())));
        for(String[] category:categories){LinearLayout row=card(body);image(row,APP+"/assets/"+category[2],128);add(row,text(category[0],20,INK,true));row.setOnClickListener(v->category(category));add(row,btn("Открыть",()->category(category)));}
        add(body,btn("Контакты и документы",()->external(SHOP)));
    }
    private void category(String[] group){frame("category",group[0]);image(body,APP+"/assets/"+group[2],180);for(String n:group[1].split("\\|"))add(body,btn(n,()->search(n.replace("котoвник","котовник"))));}
    private void search(String query){frame("search","Поиск");lastQuery=query==null?"":query.trim();EditText input=field(body,"Название растения",InputType.TYPE_CLASS_TEXT);input.setSingleLine(true);input.setText(lastQuery);add(body,btn("Найти",()->{hideKeyboard(input);search(input.getText().toString());}));input.setOnEditorActionListener((v,id,event)->{hideKeyboard(input);search(input.getText().toString());return true;});
        LinearLayout list=vertical();add(body,list);if(lastQuery.length()<2){note(list,"Введите не менее двух символов");return;}String q=lastQuery;note(list,"Получаем каталог…");async(()->find(q),data->{list.removeAllViews();note(list,"Найдено: "+data.size());if(data.isEmpty())note(list,"Растения не найдены");for(Plant p:data.subList(0,Math.min(100,data.size())))productRow(list,p);if(data.size()>100)note(list,"Показаны первые 100. Уточните название.");},list);}
    private void hideKeyboard(View v){((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(v.getWindowToken(),0);v.clearFocus();}
    private static class Plant{String name,url,image,price;List<JSONObject> members=new ArrayList<>();Plant(JSONObject o,String canonical){name=canonical;url=o.optString("url");image=o.optString("image");price=o.optString("priceText");members.add(o);}}
    private String canonical(JSONObject row){String s=row.optString("name").trim();if("22769".equals(row.optString("id")))return "Клён Гиннала";s=s.replaceFirst("(?iu)\\s*[,()]?\\s*форма\\s+(сфера на штамбе|шар|зонт|шпалера|арка|крыша|конус|куб|пирамида|спираль|штамб)\\s*\\)?$","").replaceFirst("(?iu)\\s+[(]?[cсpркk]\\s*-?\\s*\\d+(?:[.,]\\d+)?(?:\\s*[-–]\\s*[cсpркk]?\\s*\\d+(?:[.,]\\d+)?)?\\s*[)]?$","").replaceFirst("[\\s,(]+$","");return s.isEmpty()?row.optString("name"):s;}
    private List<Plant> find(String q)throws Exception{
        String raw=normalize(q),converted=keyboard(raw);JSONArray rows=null;
        try{if(catalog==null)catalog=new JSONArray(http(APP+"/catalog-index.json?v=7",null,false));rows=catalog;}catch(Exception ignored){}
        if(rows==null){rows=liveSearch(raw);if(rows.length()==0&&!converted.equals(raw))rows=liveSearch(converted);}
        LinkedHashMap<String,Plant> groups=new LinkedHashMap<>();
        for(int i=0;i<rows.length();i++){JSONObject row=rows.optJSONObject(i);if(row==null||safeShop(row.optString("url")).isEmpty())continue;String name=canonical(row),key=normalize(name);Plant p=groups.get(key);if(p==null){p=new Plant(row,name);groups.put(key,p);}else{p.members.add(row);if(p.image.isEmpty())p.image=row.optString("image");}}
        List<Plant> result=new ArrayList<>();for(Plant p:groups.values()){boolean match=normalize(p.name).contains(raw)||normalize(p.name).contains(converted);for(JSONObject m:p.members)match|=normalize(m.optString("name")).contains(raw)||normalize(m.optString("name")).contains(converted);if(match||rows!=catalog)result.add(p);}
        result.sort(Comparator.comparing(p->normalize(p.name)));return result;
    }
    private JSONArray liveSearch(String q)throws Exception{
        JSONArray rows=new JSONArray();String html=http(API+"/mobile/api/catalog?query="+URLEncoder.encode(q,"UTF-8"),null,false);
        org.jsoup.nodes.Document doc=Jsoup.parse(html,SHOP);
        for(Element e:doc.select("#product-list [itemscope][itemtype*=schema.org/Product], .list-search li:not(.all-results)")){
            Element a=e.selectFirst(".product_title a[href], .image_holder a[href], a.cover-container[href], a[href]");if(a==null)continue;Element im=e.selectFirst("img"),n=e.selectFirst("[itemprop=name]"),pr=e.selectFirst(".pricing .price, [itemprop=price], .price");
            String name=n!=null?n.text():im!=null?im.attr("alt"):a.text(),url=safeShop(a.attr("href"));if(name.trim().length()<2||url.isEmpty())continue;
            String img=im==null?"":im.hasAttr("data-src")?im.attr("data-src"):im.attr("src");rows.put(json("name",name,"url",url,"image",img.isEmpty()?"":URI.create(SHOP+"/").resolve(img).toString(),"priceText",pr==null?"":pr.text()));
        }return rows;
    }
    private void productRow(LinearLayout list,Plant p){LinearLayout c=card(list);if(!p.image.isEmpty())image(c,p.image,130);add(c,text(p.name,19,INK,true));if(!p.price.isEmpty())note(c,p.price);add(c,btn("Выбрать",()->product(p)));}
    private void product(Plant p){frame("product","Растение");heading(body,p.name);image(body,p.image,200);final LinearLayout list=vertical();add(body,list);note(list,"Проверяем предложения и остатки…");async(()->{
        JSONArray out=new JSONArray();Set<String> seen=new HashSet<>();int failed=0;for(JSONObject m:p.members){String url=safeShop(m.optString("url"));if(url.isEmpty())continue;try{JSONArray offers=post("/mobile/api/offers",json("name",m.optString("name",p.name),"productUrl",url)).optJSONArray("offers");if(offers==null)continue;for(int j=0;j<offers.length();j++){JSONObject o=offers.optJSONObject(j);if(o!=null&&!o.optString("skuId").isEmpty()&&seen.add(o.optString("skuId"))&&price(o)>0&&(!o.has("count")||o.isNull("count")||o.optInt("count")>0)){o.put("image",p.image);out.put(o);}}}catch(Exception e){failed++;}}
        if(out.length()==0&&failed>0)throw new IOException("Не удалось проверить наличие. Повторите попытку.");return json("offers",out,"failed",failed);
    },result->{list.removeAllViews();if(result.optInt("failed")>0)note(list,"Часть предложений не загрузилась");JSONArray offers=result.optJSONArray("offers");if(offers==null||offers.length()==0){note(list,"Доступных предложений нет");return;}showOfferFilters(list,offers);},list);}
    private void showOfferFilters(LinearLayout target,JSONArray offers){String[] fields={"nursery","height","container"};String[] labels={"Питомник","Размер","Форма поставки"};Spinner[] filters=new Spinner[3];LinearLayout output=vertical();
        for(int i=0;i<3;i++){note(target,labels[i]);LinkedHashSet<String> values=new LinkedHashSet<>();values.add("Все");for(int j=0;j<offers.length();j++){JSONObject o=offers.optJSONObject(j);if(o!=null&&!o.optString(fields[i]).isEmpty())values.add(o.optString(fields[i]));}Spinner sp=new Spinner(this);ArrayAdapter<String> adapter=new ArrayAdapter<>(this,android.R.layout.simple_spinner_dropdown_item,new ArrayList<>(values));sp.setAdapter(adapter);filters[i]=sp;add(target,sp);}
        add(target,output);Runnable render=()->{output.removeAllViews();int count=0;for(int j=0;j<offers.length();j++){JSONObject o=offers.optJSONObject(j);if(o==null)continue;boolean match=true;for(int k=0;k<3;k++){String selected=String.valueOf(filters[k].getSelectedItem());if(!selected.equals("Все")&&!selected.equals(o.optString(fields[k])))match=false;}if(match){count++;offerCard(output,o);}}if(count==0)note(output,"Нет предложений с этими параметрами");};
        for(Spinner sp:filters)sp.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener(){public void onItemSelected(AdapterView<?> a,View v,int pos,long id){render.run();}public void onNothingSelected(AdapterView<?> a){}});render.run();}
    private void offerCard(LinearLayout target,JSONObject o){LinearLayout v=card(target);add(v,text(o.optString("nursery","Питомник"),18,INK,true));note(v,o.optString("name")+" · "+o.optString("height")+" · "+o.optString("container"));note(v,o.isNull("count")?"Остаток уточняется":"В наличии: "+o.optInt("count")+" шт.");add(v,text(format(price(o)),22,GREEN,true));add(v,btn("В корзину",()->quantity(o)));}
    private void quantity(JSONObject o){EditText input=new EditText(this);input.setInputType(InputType.TYPE_CLASS_NUMBER);input.setText("1");new AlertDialog.Builder(this).setTitle("Количество, шт.").setView(input).setNegativeButton("Отмена",null).setPositiveButton("Добавить",(d,w)->{try{int n=Integer.parseInt(input.getText().toString());if(n<1||n>999)throw new Exception();if(addToCart(o,n))toast("Добавлено в корзину");else toast("Недостаточно остатка или неверное предложение");}catch(Exception e){toast("Введите количество от 1 до 999");}}).show();}
    private int cartCount(){int n=0;for(int i=0;i<cart.length();i++)n+=cart.optJSONObject(i).optInt("quantity");return n;}
    private boolean addToCart(JSONObject o,int n){if(n<1||o.optString("skuId").isEmpty()||o.optString("productId").isEmpty()||price(o)<=0)return false;int max=o.isNull("count")?999:Math.min(999,o.optInt("count",999));try{for(int j=0;j<cart.length();j++){JSONObject item=cart.getJSONObject(j);if(item.optString("skuId").equals(o.optString("skuId"))){int qty=item.optInt("quantity")+n;if(qty>max)return false;item.put("quantity",qty);saveCart();return true;}}if(n>max||cart.length()>=30)return false;JSONObject item=new JSONObject(o.toString());item.put("quantity",n);cart.put(item);saveCart();return true;}catch(Exception e){return false;}}
    private void saveCart(){getPreferences(0).edit().putString("native_cart",cart.toString()).apply();}
    private long total(){long cents=0;for(int i=0;i<cart.length();i++){JSONObject x=cart.optJSONObject(i);cents+=price(x)*x.optInt("quantity");}return cents;}
    private void showCart(){frame("cart","Корзина");if(cart.length()==0){note(body,"Корзина пуста");return;}for(int i=0;i<cart.length();i++){final int index=i;JSONObject x=cart.optJSONObject(i);LinearLayout c=card(body);add(c,text(x.optString("name"),19,INK,true));note(c,x.optString("nursery")+" · "+x.optString("height")+" · "+x.optString("container"));add(c,text(format(price(x)*x.optInt("quantity"))+" · "+x.optInt("quantity")+" шт.",17,GREEN,true));LinearLayout row=new LinearLayout(this);row.addView(btn("−",()->adjust(index,-1)),new LinearLayout.LayoutParams(0,-2,1));row.addView(btn("+",()->adjust(index,1)),new LinearLayout.LayoutParams(0,-2,1));row.addView(btn("Удалить",()->{cart.remove(index);saveCart();showCart();}),new LinearLayout.LayoutParams(0,-2,2));add(c,row);}heading(body,"Итого "+format(total()));note(body,"Доставка рассчитывается после заказа");add(body,btn("Оформить заказ",this::checkout));}
    private void adjust(int i,int delta){try{JSONObject x=cart.getJSONObject(i);int q=x.optInt("quantity")+delta;if(q<1){cart.remove(i);}else if(q<=999&&(x.isNull("count")||q<=x.optInt("count",999)))x.put("quantity",q);else{toast("Достигнут доступный остаток");return;}saveCart();showCart();}catch(Exception ignored){}}
    private void checkout(){frame("checkout","Оформление");heading(body,"Сумма растений: "+format(total()));note(body,BuildConfig.ENABLE_ORDERS?"Доставка рассчитывается отдельно. Данные передаются OnlyFlora для оформления заказа.":"Тестовая сборка: реальные заказы отключены до проверки.");EditText name=field(body,"Имя",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_CAP_WORDS),phone=field(body,"Телефон",InputType.TYPE_CLASS_PHONE),city=field(body,"Населённый пункт",InputType.TYPE_CLASS_TEXT),addr=field(body,"Улица, дом",InputType.TYPE_CLASS_TEXT),email=field(body,"Электронная почта (необязательно)",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS),comment=field(body,"Комментарий",InputType.TYPE_CLASS_TEXT);LinearLayout status=vertical();add(body,status);
        add(body,btn("Подтвердить заказ",()->{if(ordering||cart.length()==0)return;String n=name.getText().toString().trim(),ph=phone.getText().toString().trim(),c=city.getText().toString().trim(),a=addr.getText().toString().trim(),em=email.getText().toString().trim();if(n.length()<2||ph.replaceAll("\\D","").length()<10||c.length()<2||a.length()<3||(!em.isEmpty()&&!android.util.Patterns.EMAIL_ADDRESS.matcher(em).matches())){toast("Проверьте контактные данные и адрес");return;}new AlertDialog.Builder(this).setTitle("Отправить заказ?").setMessage("Сумма растений "+format(total())+". Стоимость доставки будет рассчитана отдельно.").setNegativeButton("Отмена",null).setPositiveButton("Отправить",(d,w)->sendOrder(json("name",n,"phone",ph,"settlement",c,"address",a,"email",em,"comment",comment.getText().toString(),"items",cart),status)).show();}));}
    private void sendOrder(JSONObject payload,LinearLayout status){if(!BuildConfig.ENABLE_ORDERS){toast("В тестовой сборке реальные заказы отключены");return;}if(ordering)return;ordering=true;status.removeAllViews();note(status,"Отправляем заказ…");String key=UUID.nameUUIDFromBytes(payload.toString().getBytes(StandardCharsets.UTF_8)).toString();try{payload.put("requestId",key);}catch(Exception ignored){}io.execute(()->{try{JSONObject response=new JSONObject(http(API+"/mobile/api/orders",payload,true));if(!response.optBoolean("ok")||response.optString("orderId").isEmpty())throw new IOException("Сервер не подтвердил заказ");runOnUiThread(()->{ordering=false;cart=new JSONArray();saveCart();frame("cart","Заказ принят");heading(body,"Заказ № "+response.optString("orderId"));note(body,"Доставка будет рассчитана отдельно.");add(body,btn("На главную",this::home));});}catch(Exception e){runOnUiThread(()->{ordering=false;status.removeAllViews();failure(status,e);note(status,"Корзина сохранена");});}});}
    private void egor(){frame("egor","Подбор растений");heading(body,"Егор Григорьевич S");note(body,"Введите перечень растений с количеством или выберите фотографию.");EditText input=field(body,"Например: клён — 3 шт.",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);input.setMinLines(4);input.setText(lastText);attachmentLabel=text(selectedImage==null?"Фотография не выбрана":"Фотография выбрана",14,MUTED,false);add(body,attachmentLabel);add(body,btn("Выбрать фото",()->{lastText=input.getText().toString();Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT);intent.setType("image/*");intent.addCategory(Intent.CATEGORY_OPENABLE);startActivityForResult(intent,40);}));add(body,btn("Убрать фото",()->{selectedImage=null;attachmentLabel.setText("Фотография не выбрана");}));LinearLayout status=vertical();add(body,status);
        add(body,btn("Распознать список",()->{lastText=input.getText().toString().trim();Uri photo=selectedImage;if(photo==null&&lastText.isEmpty()){toast("Введите список или добавьте фото");return;}String query=lastText;status.removeAllViews();note(status,"Распознаём…");async(()->{if(photo==null)return post("/egor/api/parse",json("text",query));String mime=getContentResolver().getType(photo);if(!Arrays.asList("image/jpeg","image/png","image/webp").contains(mime))throw new IOException("Поддерживаются JPEG, PNG и WebP");byte[] b=read(getContentResolver().openInputStream(photo),5*1024*1024);return post("/egor/api/extract",json("image","data:"+mime+";base64,"+android.util.Base64.encodeToString(b,android.util.Base64.NO_WRAP)));},r->{status.removeAllViews();JSONArray lines=r.optJSONArray("lines");if(lines==null||lines.length()==0){note(status,"Растения не распознаны");return;}confirmLines(lines);},status);}));}
    @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==40&&result==RESULT_OK&&data!=null){selectedImage=data.getData();if(attachmentLabel!=null)attachmentLabel.setText("Фотография выбрана");}}
    private void confirmLines(JSONArray lines){frame("egor","Проверка списка");note(body,"Проверьте название и количество перед поиском.");List<EditText> names=new ArrayList<>(),qty=new ArrayList<>();for(int i=0;i<lines.length();i++){JSONObject line=lines.optJSONObject(i);if(line==null)continue;LinearLayout c=card(body);EditText n=field(c,"Растение",InputType.TYPE_CLASS_TEXT),q=field(c,"Количество",InputType.TYPE_CLASS_NUMBER);n.setText(line.optString("name"));q.setText(String.valueOf(line.optInt("quantity",1)));names.add(n);qty.add(q);}LinearLayout status=vertical();add(body,status);add(body,btn("Подобрать",()->{JSONArray checked=new JSONArray();try{for(int i=0;i<names.size();i++){int n=Integer.parseInt(qty.get(i).getText().toString());String name=names.get(i).getText().toString().trim();if(n<1||name.length()<2)throw new Exception();JSONObject item=new JSONObject(lines.getJSONObject(i).toString());item.put("name",name);item.put("quantity",n);checked.put(item);}}catch(Exception e){toast("Проверьте названия и количество");return;}status.removeAllViews();note(status,"Подбираем предложения…");async(()->post("/egor/api/plan",json("lines",checked,"confirmed",true,"strategy","price")),r->{plan=r;results();},status);}));}
    private void results(){frame("result","Результат");if(plan==null){note(body,"Здесь появится результат подбора");add(body,btn("Подобрать растения",this::egor));return;}heading(body,"Итого: "+format(plan.optLong("totalKopecks")));note(body,"Питомников: "+plan.optInt("supplierCount"));JSONArray rows=plan.optJSONArray("rows");if(rows==null)return;for(int i=0;i<rows.length();i++){JSONObject r=rows.optJSONObject(i);if(r==null)continue;JSONObject req=r.optJSONObject("request");add(body,text(req==null?"Позиция":req.optString("name"),19,INK,true));if(r.optInt("shortage")>0)note(body,"Не найдено: "+r.optInt("shortage")+" шт.");JSONArray offers=r.optJSONArray("allocations");if(offers==null)continue;for(int j=0;j<offers.length();j++){JSONObject o=offers.optJSONObject(j);if(o==null)continue;LinearLayout c=card(body);add(c,text(o.optString("name")+" · "+o.optInt("quantity")+" шт.",18,INK,true));note(c,o.optString("nursery")+" · "+o.optString("height")+" · "+o.optString("container"));add(c,text(format(price(o)*o.optInt("quantity")),18,GREEN,true));add(c,btn("Открыть растение",()->product(new Plant(json("name",o.optString("name"),"url",o.optString("productUrl"),"image",o.optString("image")),o.optString("name")))));add(c,btn("Добавить",()->{if(addToCart(o,o.optInt("quantity")))toast("Добавлено");else toast("Предложение не добавлено");}));}}add(body,btn("В корзину",this::showCart));}
    private void external(String url){startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}
    @Override public void onBackPressed(){if(ordering){toast("Дождитесь результата отправки заказа");return;}if(screen.equals("product"))search(lastQuery);else if(screen.equals("checkout"))showCart();else if(!screen.equals("home"))home();else super.onBackPressed();}
    @Override protected void onDestroy(){super.onDestroy();io.shutdownNow();images.shutdownNow();}
}
