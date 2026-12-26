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
    private static final int GREEN=0xff07853a, INK=0xff102019, MUTED=0xff67766e, BG=0xffeff7f2, WHITE=0xffffffff, LINE=0xffdde8e0, DARK=0xff075f32;
    private static final Locale RU=new Locale("ru","RU");
    private final ExecutorService io=Executors.newFixedThreadPool(3), images=Executors.newFixedThreadPool(3);
    private final android.util.LruCache<String,Bitmap> bitmaps=new android.util.LruCache<String,Bitmap>(12*1024*1024){
        @Override protected int sizeOf(String k,Bitmap b){return b.getByteCount();}
    };
    private LinearLayout root, body, nav; private TextView cartLabel; private Typeface regularFont, boldFont; private ScrollView scroll; private int epoch=0;
    private String screen="home", lastQuery=""; private volatile JSONArray catalog, nurseryIndex; private JSONArray cart=new JSONArray(); private JSONObject plan;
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
        super.onCreate(state); try{regularFont=Typeface.createFromAsset(getAssets(),"montserrat-regular.ttf");boldFont=Typeface.createFromAsset(getAssets(),"montserrat-bold.ttf");}catch(Exception ignored){} getWindow().setStatusBarColor(0xff08753b);getWindow().setNavigationBarColor(0xff08753b);getWindow().getDecorView().setSystemUiVisibility(0);getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        try{cart=new JSONArray(getPreferences(0).getString("native_cart","[]"));}catch(Exception ignored){}
        home();io.execute(()->{try{catalogIndex();}catch(Exception ignored){}});
    }
    private int dp(float x){return Math.round(x*getResources().getDisplayMetrics().density);}
    private GradientDrawable box(int color,int radius){GradientDrawable b=new GradientDrawable();b.setColor(color);b.setCornerRadius(dp(radius));return b;}
    private TextView text(String value,int sp,int color,boolean bold){
        TextView t=new TextView(this);t.setText(value);t.setTextSize(sp);t.setTextColor(color);t.setTypeface(bold?(boldFont!=null?boldFont:Typeface.DEFAULT_BOLD):(regularFont!=null?regularFont:Typeface.DEFAULT));return t;
    }
    private LinearLayout vertical(){LinearLayout v=new LinearLayout(this);v.setOrientation(LinearLayout.VERTICAL);return v;}
    private void pad(LinearLayout v,int n){v.setPadding(dp(n),dp(n),dp(n),dp(n));}
    private void add(LinearLayout to,View v){LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.bottomMargin=dp(10);to.addView(v,lp);}
    private GradientDrawable outline(int color,int radius){GradientDrawable b=box(color,radius);b.setStroke(dp(1),LINE);return b;}
    private LinearLayout card(LinearLayout into){LinearLayout v=vertical();pad(v,13);v.setBackground(outline(WHITE,18));add(into,v);return v;}
    private TextView pill(String label,int color,int bg,Runnable action){TextView b=text(label,14,color,true);b.setGravity(Gravity.CENTER);b.setPadding(dp(16),dp(10),dp(16),dp(10));b.setMinHeight(dp(44));b.setBackground(outline(bg,14));b.setOnClickListener(v->action.run());return b;}
    private Button btn(String label,Runnable action){Button b=new Button(this);b.setText(label);b.setTextSize(15);b.setAllCaps(false);b.setTextColor(WHITE);b.setBackground(box(GREEN,14));b.setMinHeight(dp(44));b.setTypeface(boldFont!=null?boldFont:Typeface.DEFAULT_BOLD);b.setElevation(0);b.setOnClickListener(v->action.run());return b;}
    private void heading(LinearLayout into,String label){add(into,text(label,20,INK,true));}
    private void note(LinearLayout into,String label){add(into,text(label,14,MUTED,false));}
    private EditText field(LinearLayout into,String hint,int kind){EditText e=new EditText(this);e.setHint(hint);e.setTextColor(INK);e.setInputType(kind);e.setTextSize(14);e.setTypeface(regularFont!=null?regularFont:Typeface.DEFAULT);e.setBackground(outline(WHITE,14));e.setPadding(dp(13),dp(10),dp(13),dp(10));e.setMinHeight(dp(46));add(into,e);return e;}
    private void frame(String page,String title){
        epoch++;screen=page;root=vertical();root.setBackgroundColor(0xff08753b);root.setFocusableInTouchMode(true);
        // Keep content within real system bar and keyboard insets on Android 15/16.
        root.setOnApplyWindowInsetsListener((v,insets)->{
            if(Build.VERSION.SDK_INT>=30){android.graphics.Insets a=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());android.graphics.Insets k=insets.getInsets(WindowInsets.Type.ime());v.setPadding(a.left,a.top,a.right,Math.max(a.bottom,k.bottom));}
            else v.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());
            return insets;
        });
        LinearLayout header=new LinearLayout(this);header.setGravity(Gravity.CENTER_VERTICAL);header.setPadding(dp(16),dp(10),dp(16),dp(10));header.setBackgroundColor(WHITE);
        Icon mark=new Icon("brand",INK);mark.setBackground(box(WHITE,12));mark.setElevation(dp(3));header.addView(mark,new LinearLayout.LayoutParams(dp(46),dp(46)));mark.setOnClickListener(v->home());
        LinearLayout brand=vertical();brand.setPadding(dp(9),0,0,0);TextView word=text("OnlyFlora",21,INK,true);android.text.SpannableString logo=new android.text.SpannableString("OnlyFlora");logo.setSpan(new android.text.style.ForegroundColorSpan(0xff69d400),4,9,0);word.setText(logo);brand.addView(word);brand.addView(text("Бедный не имеет тени",9,MUTED,true));header.addView(brand,new LinearLayout.LayoutParams(0,-2,1));brand.setOnClickListener(v->home());
        Icon download=new Icon("download",INK);download.setBackground(outline(WHITE,14));header.addView(download,new LinearLayout.LayoutParams(dp(42),dp(42)));download.setContentDescription("Версия приложения");download.setOnClickListener(v->new AlertDialog.Builder(this).setTitle("OnlyFlora").setMessage("Версия "+BuildConfig.VERSION_NAME+" — тестовая сборка").setPositiveButton("ОК",null).show());root.addView(header);
        scroll=new ScrollView(this);scroll.setBackgroundColor(BG);scroll.setFillViewport(true);body=vertical();pad(body,14);scroll.addView(body);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        if(!page.equals("home")){LinearLayout bar=new LinearLayout(this);bar.setGravity(Gravity.CENTER_VERTICAL);Icon back=new Icon("back",GREEN);bar.addView(back,new LinearLayout.LayoutParams(dp(40),dp(40)));back.setOnClickListener(v->onBackPressed());TextView titleView=text(title,18,INK,true);bar.addView(titleView,new LinearLayout.LayoutParams(0,-2,1));add(body,bar);}
        nav=new LinearLayout(this);nav.setGravity(Gravity.CENTER);nav.setBackgroundColor(WHITE);nav.setPadding(dp(2),dp(4),dp(2),dp(7));
        navItem("Главная","home",this::home);navItem("Поиск","search",()->search(lastQuery));navItem("Подбор","egor",this::egor);
        navItem("Результат","result",this::results);navItem("Корзина","cart",this::showCart);root.addView(nav,new LinearLayout.LayoutParams(-1,dp(72)));
        setContentView(root);root.requestFocus();root.requestApplyInsets();
    }
    private void navItem(String name,String route,Runnable action){LinearLayout item=vertical();item.setGravity(Gravity.CENTER);int color=screen.equals(route)?GREEN:MUTED;Icon icon=new Icon(route,route.equals("egor")?WHITE:color);
        int size=route.equals("egor")?40:29;if(route.equals("egor"))icon.setBackground(box(GREEN,30));item.addView(icon,new LinearLayout.LayoutParams(dp(size),dp(size)));TextView label=text(route.equals("cart")&&cartCount()>0?name+" ("+cartCount()+")":name,9,color,false);label.setGravity(Gravity.CENTER);item.addView(label);if(route.equals("cart"))cartLabel=label;nav.addView(item,new LinearLayout.LayoutParams(0,-1,1));item.setOnClickListener(x->action.run());}
    private class Icon extends View{final String type;final Paint p=new Paint(3);final int color;Icon(String t,int c){super(MainActivity.this);type=t;color=c;}void path(Canvas c,float... xy){Path a=new Path();a.moveTo(xy[0],xy[1]);for(int i=2;i<xy.length;i+=2)a.lineTo(xy[i],xy[i+1]);c.drawPath(a,p);}
        @Override protected void onDraw(Canvas c){super.onDraw(c);float size=dp(21);c.save();c.translate((getWidth()-size)/2,(getHeight()-size)/2);c.scale(size/24,size/24);p.setColor(color);p.setStyle(Paint.Style.STROKE);p.setStrokeWidth(1.8f);p.setStrokeCap(Paint.Cap.ROUND);p.setStrokeJoin(Paint.Join.ROUND);
        switch(type){case "brand":{c.restore();c.save();float z=Math.min(getWidth(),getHeight())/64f;c.scale(z,z);p.setStyle(Paint.Style.FILL);Path a=new Path();a.moveTo(10.5f,17.2f);a.cubicTo(25.6f,17.3f,35.5f,24.5f,39.3f,39.6f);a.cubicTo(27.6f,41.3f,17.8f,37,13.3f,29.3f);a.cubicTo(11.3f,25.8f,10.3f,21.8f,10.5f,17.2f);a.close();p.setColor(0xff69d400);c.drawPath(a,p);a=new Path();a.moveTo(53.7f,17.5f);a.cubicTo(41.9f,18,33,24.3f,29.6f,39.7f);a.cubicTo(40.1f,40.9f,48,36.5f,51.6f,28.6f);a.cubicTo(53.3f,24.9f,54,21.2f,53.7f,17.5f);a.close();p.setColor(0xff071a13);c.drawPath(a,p);p.setColor(WHITE);c.drawCircle(29.9f,37.7f,4.8f,p);break;}case "labyrinth":path(c,5,20,11,15,19,6);Path leaf=new Path();leaf.moveTo(5,16);leaf.cubicTo(11,17,17,10,19,6);leaf.cubicTo(22,16,15,22,10,21);c.drawPath(leaf,p);break;case "home":path(c,2,11,12,2,22,11,20,11,20,22,14,22,14,15,10,15,10,22,4,22,4,11);break;case "search":c.drawCircle(10,10,7,p);path(c,15,15,22,22);break;
        case "egor":path(c,8,3,3,3,3,8);path(c,16,3,21,3,21,8);path(c,3,16,3,21,8,21);path(c,21,16,21,21,16,21);path(c,7,9,17,9);path(c,7,14,17,14);break;
        case "result":for(int y=6;y<=18;y+=6)path(c,4,y,20,y);break;case "cart":path(c,2,3,5,3,8,17,19,17,22,7,6,7);c.drawCircle(9,21,1,p);c.drawCircle(18,21,1,p);break;
        case "camera":path(c,3,7,7,7,9,4,15,4,17,7,21,7,21,20,3,20,3,7);c.drawCircle(12,13,4,p);break;case "download":path(c,12,3,12,15,8,11);path(c,12,15,16,11);path(c,4,16,4,21,20,21,20,16);break;case "back":path(c,18,12,5,12,11,6);path(c,5,12,11,18);break;}c.restore();}
    }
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
        c.setRequestProperty("Accept","application/json, text/html");c.setRequestProperty("User-Agent","OnlyFloraAndroid/2.0.10");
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
    private void loadImage(ImageView view,String url,String fallback){loadImage(view,url,fallback,false);}
    private void loadImage(ImageView view,String url,String fallback,boolean full){
        String safe=url==null?"":safeImage(url);if(url==null||url.trim().isEmpty()||safe.endsWith("/"))safe="";
        Bitmap cached=bitmaps.get(safe+(full?"#full":""));if(cached!=null){view.setImageBitmap(cached);if(full)view.setMinimumHeight(0);return;}final String source=safe;
        images.execute(()->{Bitmap bitmap=fetchBitmap(source,full);if(bitmap==null&&!fallback.isEmpty())bitmap=fetchBitmap(safeImage(fallback),full);final Bitmap ready=bitmap;runOnUiThread(()->{if(ready!=null){view.setImageBitmap(ready);if(full){view.setMinimumHeight(0);view.requestLayout();}if(view.getScaleType()==ImageView.ScaleType.MATRIX)heroMatrix(view);}else view.setVisibility(View.GONE);});});
    }
    private void heroMatrix(ImageView v){android.graphics.drawable.Drawable d=v.getDrawable();if(d==null||v.getWidth()==0||v.getHeight()==0)return;int w=d.getIntrinsicWidth(),h=d.getIntrinsicHeight();if(w<=0||h<=0)return;float scale=Math.max(v.getWidth()/(float)w,v.getHeight()/(float)h);Matrix m=new Matrix();m.setScale(scale,scale);m.postTranslate((v.getWidth()-w*scale)*.58f,(v.getHeight()-h*scale)*.5f);v.setImageMatrix(m);}
    private Bitmap fetchBitmap(String safe,boolean full){if(safe.isEmpty())return null;String cacheKey=safe+(full?"#full":"");Bitmap cached=bitmaps.get(cacheKey);if(cached!=null)return cached;try{HttpURLConnection c=(HttpURLConnection)new URL(safe).openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(7000);c.setReadTimeout(9000);byte[] bytes;try{int code=c.getResponseCode();if(code>=300&&code<400){String redirect=safeImage(URI.create(safe).resolve(c.getHeaderField("Location")).toString());if(!redirect.isEmpty()&&!redirect.equals(safe)){HttpURLConnection d=(HttpURLConnection)new URL(redirect).openConnection();d.setInstanceFollowRedirects(false);d.setConnectTimeout(7000);d.setReadTimeout(9000);try{bytes=read(d.getInputStream(),8*1024*1024);}finally{d.disconnect();}}else return null;}else bytes=read(c.getInputStream(),8*1024*1024);}finally{c.disconnect();}BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(bytes,0,bytes.length,o);if(o.outWidth<=0||o.outHeight<=0)return null;boolean hero=safe.startsWith(API+"/egor/assets/marketplace-hero-");o.inSampleSize=CatalogRules.imageSample(o.outWidth,o.outHeight,hero||full?2400:1000);o.inJustDecodeBounds=false;Bitmap bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.length,o);if(bitmap!=null)bitmaps.put(cacheKey,bitmap);return bitmap;}catch(Exception ignored){return null;}}
    private ImageView imageView(String url,String fallback,boolean crop){ImageView v=new ImageView(this);v.setScaleType(crop?ImageView.ScaleType.CENTER_CROP:ImageView.ScaleType.FIT_CENTER);v.setBackground(box(BG,10));v.setClipToOutline(true);loadImage(v,url,fallback);return v;}
    private ImageView fullImage(String url,String fallback){ImageView v=new ImageView(this);v.setScaleType(ImageView.ScaleType.FIT_CENTER);v.setAdjustViewBounds(true);v.setMinimumHeight(dp(150));v.setBackgroundColor(WHITE);loadImage(v,url,fallback,true);return v;}
    private void image(LinearLayout in,String url,int height){if(url==null||url.isEmpty())return;ImageView view=imageView(url,"",false);LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,dp(height));lp.bottomMargin=dp(9);in.addView(view,lp);}
    private String fallback(Plant p){return CatalogRules.categoryImage(p.name);}
    private String checkedPhoto(String raw){String safe=safeImage(raw);return CatalogRules.productPhoto(safe)?safe:"";}
    private LinearLayout searchBox(String hint,String initial,boolean camera){LinearLayout wrap=vertical();LinearLayout row=new LinearLayout(this);row.setGravity(Gravity.CENTER_VERTICAL);row.setBackground(outline(WHITE,17));row.setPadding(dp(12),dp(5),dp(8),dp(5));Icon glass=new Icon("search",MUTED);row.addView(glass,new LinearLayout.LayoutParams(dp(22),dp(32)));EditText e=new EditText(this);e.setTextSize(15);e.setSingleLine(true);e.setTypeface(regularFont!=null?regularFont:Typeface.DEFAULT);e.setBackgroundColor(Color.TRANSPARENT);e.setHint(hint);e.setText(initial);e.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);row.addView(e,new LinearLayout.LayoutParams(0,dp(40),1));Runnable go=()->{hideKeyboard(e);search(e.getText().toString());};e.setOnEditorActionListener((v,id,event)->{go.run();return true;});glass.setOnClickListener(v->go.run());Icon right=new Icon(camera?"camera":"search",WHITE);right.setBackground(box(GREEN,12));row.addView(right,new LinearLayout.LayoutParams(dp(37),dp(37)));right.setOnClickListener(v->{if(camera){hideKeyboard(e);egor();}else go.run();});wrap.addView(row);LinearLayout panel=suggestionPanel();wrap.addView(panel);bindSuggestions(e,panel,camera);return wrap;}
    private synchronized JSONArray catalogIndex()throws Exception{
        if(catalog==null)catalog=new JSONArray(http(APP+"/catalog-index.json?v=7",null,false));return catalog;
    }
    private static class Suggestion {
        final String label;final Plant plant;final JSONObject nursery;
        Suggestion(String label,Plant plant,JSONObject nursery){this.label=label;this.plant=plant;this.nursery=nursery;}
    }
    private List<Suggestion> suggestions(String q,boolean includeNurseries)throws Exception{
        String raw=normalize(q),converted=keyboard(raw);LinkedHashMap<String,Plant> groups=new LinkedHashMap<>();
        JSONArray index=new JSONArray();try{index=catalogIndex();}catch(Exception ignored){}
        for(int i=0;i<index.length();i++){JSONObject row=index.optJSONObject(i);if(row==null||safeShop(row.optString("url")).isEmpty())continue;String name=canonical(row);if(!CatalogRules.suggestionMatches(raw,name)&&!CatalogRules.suggestionMatches(converted,name))continue;String key=CatalogRules.key(name);Plant p=groups.get(key);if(p==null){p=new Plant(row,name);p.suggested=true;groups.put(key,p);}else p.members.add(row);}
        if(groups.isEmpty()){try{for(Plant p:find(q,false)){p.suggested=true;groups.put(CatalogRules.key(p.name),p);}}catch(Exception ignored){}}
        ArrayList<Plant> sorted=new ArrayList<>(groups.values());sorted.sort(Comparator.comparingInt((Plant p)->CatalogRules.sameName(p.name,raw)?0:CatalogRules.key(p.name).startsWith(CatalogRules.key(raw))?1:2).thenComparing(p->normalize(p.name)));
        ArrayList<Suggestion> out=new ArrayList<>();
        if(includeNurseries){try{JSONArray ns=getNurseries();for(int i=0;i<ns.length()&&out.size()<2;i++){JSONObject n=ns.optJSONObject(i);if(n==null)continue;String name=n.optString("name");if(CatalogRules.suggestionMatches(raw,name)||CatalogRules.suggestionMatches(converted,name))out.add(new Suggestion(name,null,n));}}catch(Exception ignored){}}
        for(Plant p:sorted){if(out.size()>=7)break;out.add(new Suggestion(p.name,p,null));}
        return out;
    }
    private void bindSuggestions(EditText input,LinearLayout below,boolean includeNurseries){
        final int requestEpoch=epoch;final Handler handler=new Handler(Looper.getMainLooper());final Runnable[] pending={null};final int[] generation={0};
        below.setVisibility(View.GONE);
        Runnable clear=()->{generation[0]++;if(pending[0]!=null)handler.removeCallbacks(pending[0]);below.removeAllViews();below.setVisibility(View.GONE);};
        Runnable schedule=()->{
            clear.run();String q=input.getText().toString().trim();if(q.length()<2||!input.hasFocus())return;int ticket=generation[0];
            pending[0]=()->io.execute(()->{try{List<Suggestion> rows=suggestions(q,includeNurseries);runOnUiThread(()->{
                if(epoch!=requestEpoch||ticket!=generation[0]||!input.hasFocus()||!input.getText().toString().trim().equals(q)||isDestroyed())return;
                below.removeAllViews();if(rows.isEmpty()){below.setVisibility(View.GONE);return;}
                ScrollView box=new ScrollView(MainActivity.this);box.setFillViewport(false);box.setNestedScrollingEnabled(true);LinearLayout content=vertical();box.addView(content);
                for(Suggestion item:rows){LinearLayout row=new LinearLayout(MainActivity.this);row.setGravity(Gravity.CENTER_VERTICAL);row.setPadding(dp(10),dp(8),dp(10),dp(8));row.setMinimumHeight(dp(44));
                    View icon=item.nursery!=null?nurseryLogo(item.label):imageView(item.plant.image,fallback(item.plant),false);row.addView(icon,new LinearLayout.LayoutParams(dp(32),dp(32)));
                    TextView name=text(item.label,13,INK,true);name.setPadding(dp(10),0,dp(6),0);name.setMaxLines(2);row.addView(name,new LinearLayout.LayoutParams(0,-2,1));row.addView(text("›",19,GREEN,true));row.setOnClickListener(v->{clear.run();hideKeyboard(input);lastQuery=q;if(item.nursery!=null)openNursery(item.nursery);else product(item.plant);});content.addView(row);
                    View divider=new View(MainActivity.this);divider.setBackgroundColor(LINE);content.addView(divider,new LinearLayout.LayoutParams(-1,dp(1)));
                }
                below.addView(box,new LinearLayout.LayoutParams(-1,dp(Math.min(224,rows.size()*50))));below.setVisibility(View.VISIBLE);
            });}catch(Exception ignored){}});
            handler.postDelayed(pending[0],250);
        };
        input.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int a,int c,int f){}public void onTextChanged(CharSequence s,int a,int b,int c){schedule.run();}public void afterTextChanged(android.text.Editable e){}});
        input.setOnFocusChangeListener((v,focus)->{if(focus)schedule.run();else clear.run();});
    }
    private LinearLayout suggestionPanel(){LinearLayout panel=vertical();panel.setBackground(outline(WHITE,14));panel.setClipToOutline(true);return panel;}
    private void home(){lastNursery=null;frame("home","Торговая площадка");add(body,searchBox("Найти растение или питомник","",true));
        FrameLayout hero=new FrameLayout(this);hero.setBackground(box(0xff0b4029,24));hero.setClipToOutline(true);String season=CatalogRules.marketplaceSeason(Calendar.getInstance().get(Calendar.MONTH)+1);ImageView media=imageView(API+"/egor/assets/marketplace-hero-"+season+".jpg","",true);media.setBackgroundColor(Color.TRANSPARENT);media.setClipToOutline(false);FrameLayout.LayoutParams mediaParams=new FrameLayout.LayoutParams(-1,-1);mediaParams.setMargins(-dp(26),-dp(26),-dp(26),-dp(26));hero.addView(media,mediaParams);media.setScaleType(ImageView.ScaleType.MATRIX);media.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,orr,ob)->heroMatrix(media));View shade=new View(this);shade.setBackground(new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,new int[]{0xef032a19,0xa4032a19,0x10032a19}));hero.addView(shade,new FrameLayout.LayoutParams(-1,-1));LinearLayout copy=vertical();pad(copy,20);TextView eyebrow=text("ТОРГОВАЯ ПЛОЩАДКА",10,WHITE,true);eyebrow.setLetterSpacing(.12f);add(copy,eyebrow);TextView h=text("Растения от\nпитомников\nРоссии",31,WHITE,true);h.setLetterSpacing(-.04f);h.setIncludeFontPadding(false);h.setLineSpacing(0,1.02f);h.setMaxWidth(dp(270));add(copy,h);TextView desc=text("Предложения питомников и садовых центров со всей России",13,WHITE,false);desc.setMaxWidth(dp(235));desc.setLineSpacing(0,1.3f);add(copy,desc);TextView open=pill("Открыть площадку",DARK,WHITE,this::allCategories);copy.addView(open,new LinearLayout.LayoutParams(-2,-2));hero.addView(copy,new FrameLayout.LayoutParams(-1,-2));hero.setMinimumHeight(dp(278));add(body,hero);Runnable parallax=()->{if(android.provider.Settings.Global.getFloat(getContentResolver(),android.provider.Settings.Global.ANIMATOR_DURATION_SCALE,1f)==0f)return;float shift=(scroll.getHeight()*.5f-(hero.getTop()-scroll.getScrollY())-hero.getHeight()*.5f)*.09f;media.setTranslationY(Math.max(-dp(24),Math.min(dp(24),shift)));};scroll.setOnScrollChangeListener((v,x,y,ox,oy)->parallax.run());hero.post(parallax);
        LinearLayout benefits=new LinearLayout(this);benefits.setBackground(outline(WHITE,18));benefits.setPadding(dp(8),dp(12),dp(8),dp(12));String[][] info={{"50+","садовых центров"},{"РФ","доставка по России"},{"✓","проверенные питомники"}};for(String[] x:info){LinearLayout item=vertical();item.setGravity(Gravity.CENTER);TextView top=text(x[0],15,GREEN,true);top.setGravity(Gravity.CENTER);item.addView(top);TextView bottom=text(x[1],9,MUTED,false);bottom.setGravity(Gravity.CENTER);item.addView(bottom);benefits.addView(item,new LinearLayout.LayoutParams(0,-2,1));}add(body,benefits);
        LinearLayout nurseries=card(body);nurseries.setBackground(outline(0xffe9f6ed,22));section(nurseries,"Питомники","Все питомники",this::nurseryList);TextView nurseryHint=text("Питомники в актуальном каталоге",10,MUTED,false);add(nurseries,nurseryHint);EditText nurserySearch=field(nurseries,"Найти питомник",InputType.TYPE_CLASS_TEXT);nurserySearch.setSingleLine();nurserySearch.setFocusable(false);nurserySearch.setOnClickListener(v->nurseryList());HorizontalScrollView strip=new HorizontalScrollView(this);strip.setHorizontalScrollBarEnabled(false);LinearLayout logos=new LinearLayout(this);strip.addView(logos);add(nurseries,strip);async(this::getNurseries,arr->{nurseryHint.setText(arr.length()+" питомников в актуальном каталоге");for(int i=0;i<arr.length();i++){JSONObject n=arr.optJSONObject(i);if(n==null)continue;String label=n.optString("name",n.optString("title"));if(label.isEmpty())continue;LinearLayout item=vertical();item.setGravity(Gravity.CENTER);item.addView(nurseryLogo(label),new LinearLayout.LayoutParams(dp(54),dp(54)));TextView name=text(label,9,INK,true);name.setGravity(Gravity.CENTER);name.setMaxLines(2);item.addView(name);logos.addView(item,new LinearLayout.LayoutParams(dp(80),-2));item.setOnClickListener(v->openNursery(n));}},nurseries);
        section(body,"Категории","Смотреть все",this::allCategories);String[] names={"Лиственные","Хвойные","Кустарники","Многолетники"};for(int i=0;i<4;i+=2){LinearLayout r=new LinearLayout(this);for(int j=i;j<i+2;j++){final int k=j;LinearLayout tile=vertical();tile.setBackground(outline(WHITE,18));tile.setClipToOutline(true);String file=k==1?"category-conifers.webp":k==2?"category-shrubs.webp":categories[k][2];tile.addView(imageView(APP+"/assets/"+file,"",false),new LinearLayout.LayoutParams(-1,dp(118)));TextView title=text(names[k],13,INK,true);title.setPadding(dp(11),dp(10),dp(11),dp(12));tile.addView(title);LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-2,1);if(j==i)lp.rightMargin=dp(10);r.addView(tile,lp);tile.setOnClickListener(v->category(categories[k]));}add(body,r);}
        add(body,pill("OF    Контакты и документы    ›",INK,WHITE,this::legal));ImageView footer=fullImage(SHOP+"/wa-data/public/site/themes/onlytest/html_bg_thumbs/user_bg.png","");footer.setContentDescription("Тимирязевская академия");add(body,footer);}
    private void section(LinearLayout parent,String name,String link,Runnable action){LinearLayout r=new LinearLayout(this);r.setGravity(Gravity.CENTER_VERTICAL);TextView h=text(name,19,INK,true);r.addView(h,new LinearLayout.LayoutParams(0,-2,1));TextView t=text(link,12,GREEN,true);r.addView(t);t.setOnClickListener(v->action.run());add(parent,r);}
    private String initials(String s){StringBuilder a=new StringBuilder();for(String x:s.split(" +"))if(!x.isEmpty()&&a.length()<2)a.append(x.charAt(0));return a.toString().toUpperCase(RU);}
    private JSONArray getNurseries()throws Exception{JSONArray cached=nurseryIndex;if(cached!=null)return cached;cached=new JSONArray(http(APP+"/nurseries-index.json?v=4",null,false));nurseryIndex=cached;return cached;}
    private View nurseryLogo(String label){
        String key=CatalogRules.nurseryLogoKey(label);
        if(!key.isEmpty()){
            Bitmap b=bitmaps.get("nursery:"+key);
            if(b==null)try(InputStream in=getAssets().open("nursery-logos/"+key+".webp")){
                b=BitmapFactory.decodeStream(in);if(b!=null)bitmaps.put("nursery:"+key,b);
            }catch(IOException ignored){}
            if(b!=null){
                Bitmap round=bitmaps.get("nursery-round:"+key);
                if(round==null){round=roundNurseryLogo(b,key);bitmaps.put("nursery-round:"+key,round);}
                ImageView image=new ImageView(this);image.setImageBitmap(round);image.setScaleType(ImageView.ScaleType.FIT_CENTER);
                image.setContentDescription(label);return image;
            }
        }
        // Neutral initials, not an invented brand or a mismatched logo.
        int[][] tones={{0xff075f32,0xff0aa04b},{0xff174e3d,0xff2d8b66},{0xff5f3f20,0xff9a6b32},{0xff16485e,0xff2683a4},{0xff4b3c70,0xff7965a6},{0xff6a2f3f,0xffa95369}};
        int n=Math.floorMod(CatalogRules.key(label).hashCode(),tones.length);
        GradientDrawable bg=new GradientDrawable(GradientDrawable.Orientation.TL_BR,tones[n]);bg.setCornerRadius(dp(40));
        TextView mark=text(CatalogRules.nurseryInitials(label),15,WHITE,true);mark.setGravity(Gravity.CENTER);mark.setBackground(bg);mark.setContentDescription(label);return mark;
    }
    /** Draw a single real circular avatar. Match the brand background and fit the artwork within the safe circle. */
    private Bitmap roundNurseryLogo(Bitmap raw,String key){
        final int size=256;final float center=size/2f;
        boolean solid=key.equals("greenstar")||key.equals("business")||key.equals("imperial")||key.equals("kaverino");
        boolean quadrant=key.equals("mnogoleta");
        // The supplier's square scan has a few light pixels along the outside only.
        if(quadrant&&raw.getWidth()>20&&raw.getHeight()>20)raw=Bitmap.createBitmap(raw,3,5,raw.getWidth()-4,raw.getHeight()-10);
        final int w=raw.getWidth(),h=raw.getHeight();
        int bg=solid?raw.getPixel(0,0):WHITE;
        int[] pixels=new int[w*h];raw.getPixels(pixels,0,w,0,0,w,h);
        double radius=0;
        for(int y=0;y<h;y++)for(int x=0;x<w;x++){
            int c=pixels[y*w+x];int diff=Math.max(Math.abs(Color.red(c)-Color.red(bg)),Math.max(Math.abs(Color.green(c)-Color.green(bg)),Math.abs(Color.blue(c)-Color.blue(bg))));
            if(diff>(solid?18:32))radius=Math.max(radius,Math.hypot(x+.5-w/2.0,y+.5-h/2.0));
        }
        if(quadrant||radius<1)radius=Math.hypot(w/2.0,h/2.0);
        float scale=(float)(112.0/radius);
        float left=center-w*scale/2,top=center-h*scale/2;
        Bitmap base=Bitmap.createBitmap(size,size,Bitmap.Config.ARGB_8888);
        Canvas stage=new Canvas(base);stage.drawColor(bg);
        Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
        if(quadrant){
            // Extend the four colours of the original emblem, not a white square frame.
            BitmapShader edge=new BitmapShader(raw,Shader.TileMode.CLAMP,Shader.TileMode.CLAMP);
            Matrix toAvatar=new Matrix();toAvatar.setScale(scale,scale);toAvatar.postTranslate(left,top);edge.setLocalMatrix(toAvatar);
            paint.setShader(edge);stage.drawRect(0,0,size,size,paint);paint.setShader(null);
        }else stage.drawBitmap(raw,null,new RectF(left,top,left+w*scale,top+h*scale),paint);
        Bitmap result=Bitmap.createBitmap(size,size,Bitmap.Config.ARGB_8888);
        Canvas output=new Canvas(result);paint.setShader(new BitmapShader(base,Shader.TileMode.CLAMP,Shader.TileMode.CLAMP));
        output.drawCircle(center,center,center-1,paint);paint.setShader(null);
        if(!solid&&!quadrant){paint.setColor(LINE);paint.setStyle(Paint.Style.STROKE);paint.setStrokeWidth(1.5f);output.drawCircle(center,center,center-1.5f,paint);}
        return result;
    }
    private String nurseryFilter="";
    private void nurseryList(){frame("nurseries","Питомники");EditText input=field(body,"Найти питомник",InputType.TYPE_CLASS_TEXT);LinearLayout list=vertical();add(body,list);async(this::getNurseries,arr->{Runnable draw=()->{list.removeAllViews();String q=normalize(input.getText().toString());ArrayList<JSONObject> visible=new ArrayList<>();for(int i=0;i<arr.length();i++){JSONObject n=arr.optJSONObject(i);if(n!=null&&normalize(n.optString("name")).contains(q))visible.add(n);}for(int i=0;i<visible.size();i+=3){LinearLayout r=new LinearLayout(this);for(int j=0;j<3;j++){LinearLayout cell=vertical();cell.setGravity(Gravity.CENTER);r.addView(cell,new LinearLayout.LayoutParams(0,-2,1));if(i+j>=visible.size())continue;JSONObject n=visible.get(i+j);String label=n.optString("name");cell.addView(nurseryLogo(label),new LinearLayout.LayoutParams(dp(62),dp(62)));TextView t=text(label,10,INK,true);t.setGravity(Gravity.CENTER);cell.addView(t);cell.setOnClickListener(v->openNursery(n));}add(list,r);}note(list,"Найдено: "+visible.size());};input.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int a,int c,int f){}public void onTextChanged(CharSequence s,int a,int b,int c){draw.run();}public void afterTextChanged(android.text.Editable e){}});draw.run();},list);}
    private JSONObject lastNursery;
    private void openNursery(JSONObject n){lastNursery=n;String name=n.optString("name");frame("nursery",name);EditText query=field(body,"Найти растение",InputType.TYPE_CLASS_TEXT);LinearLayout list=vertical();add(body,list);note(list,"Загружаем полный прайс…");async(()->{String file=n.optString("file");if(!file.matches("/nurseries/[a-fA-F0-9]+\\.json(?:\\?v=[0-9]+)?"))throw new IOException("Некорректная ссылка прайса");return new JSONObject(http(APP+file,null,false));},data->{JSONArray strings=data.optJSONArray("s"),rows=data.optJSONArray("p");if(strings==null||rows==null)throw new IOException("Прайс недоступен");ArrayList<Plant> plants=new ArrayList<>();for(int i=0;i<rows.length();i++){JSONArray row=rows.optJSONArray(i);if(row==null)continue;String plantName=stringAt(strings,row.optInt(0));if(plantName.isEmpty())continue;Plant p=new Plant(json("name",plantName,"priceText","от "+format(row.optLong(3)),"latin",stringAt(strings,row.optInt(1))),plantName);p.nursery=name;p.members.clear();JSONArray offerRows=row.optJSONArray(4);if(offerRows!=null)for(int j=0;j<offerRows.length();j++){JSONArray o=offerRows.optJSONArray(j);if(o==null)continue;p.priceList.put(json("sku",stringAt(strings,o.optInt(0)),"name",plantName,"nursery",name,"height",stringAt(strings,o.optInt(1)),"girth",stringAt(strings,o.optInt(2)),"formType",stringAt(strings,o.optInt(4)),"container",stringAt(strings,o.optInt(5)),"priceKopecks",o.optLong(6),"count",o.isNull(7)?JSONObject.NULL:o.optInt(7)));}plants.add(p);}
        final int[] limit={60};Runnable[] draw=new Runnable[1];draw[0]=()->{list.removeAllViews();String q=normalize(query.getText().toString());ArrayList<Plant> matching=new ArrayList<>();for(Plant p:plants)if(CatalogRules.matches(q,p.name))matching.add(p);note(list,"Полный прайс · "+matching.size()+" растений");for(int i=0;i<Math.min(limit[0],matching.size());i++)productRow(list,matching.get(i));if(limit[0]<matching.size())add(list,btn("Показать ещё",()->{limit[0]+=60;draw[0].run();}));};
        query.addTextChangedListener(new android.text.TextWatcher(){public void beforeTextChanged(CharSequence s,int st,int c,int a){}public void onTextChanged(CharSequence s,int st,int b,int c){limit[0]=60;draw[0].run();}public void afterTextChanged(android.text.Editable e){}});draw[0].run();},list);}
    private String stringAt(JSONArray s,int i){return i>0?s.optString(i-1):"";}
    private void allCategories(){frame("category","Категории");for(String[] group:categories){LinearLayout row=card(body);add(row,text(group[0]+"   ›",16,INK,true));row.setOnClickListener(v->category(group));}}
    private void legal(){frame("legal","Контакты и документы");add(body,text("agro@onlyflora.ru",15,GREEN,true));add(body,btn("Политика обработки персональных данных",()->external(APP+"/privacy/")));add(body,btn("Правила торговой площадки",()->external(APP+"/marketplace-rules/")));add(body,btn("Удаление аккаунта и данных",()->external(APP+"/account-deletion/")));}
    private void category(String[] group){frame("category",group[0]);for(String n:group[1].split("\\|")){String query=n.replace("котoвник","котовник");LinearLayout c=card(body);LinearLayout r=new LinearLayout(this);r.setGravity(Gravity.CENTER_VERTICAL);Plant plant=new Plant(json("name",query),query);r.addView(imageView(fallback(plant),"",true),new LinearLayout.LayoutParams(dp(40),dp(40)));TextView label=text(query.substring(0,1).toUpperCase(RU)+query.substring(1),14,INK,true);label.setPadding(dp(10),0,0,0);r.addView(label,new LinearLayout.LayoutParams(0,-2,1));r.addView(text("›",24,GREEN,true));c.addView(r);c.setOnClickListener(v->search(query));}}
    private void search(String query){lastNursery=null;frame("search","Поиск");lastQuery=query==null?"":query.trim();EditText input=field(body,"Название растения",InputType.TYPE_CLASS_TEXT);input.setSingleLine(true);input.setText(lastQuery);LinearLayout panel=suggestionPanel();add(body,panel);bindSuggestions(input,panel,false);add(body,btn("Найти",()->{hideKeyboard(input);search(input.getText().toString());}));input.setOnEditorActionListener((v,id,event)->{hideKeyboard(input);search(input.getText().toString());return true;});
        LinearLayout list=vertical();add(body,list);if(lastQuery.length()<2){note(list,"Введите не менее двух символов");return;}String q=lastQuery;note(list,"Получаем каталог…");async(()->find(q),data->{list.removeAllViews();note(list,"Найдено: "+data.size());if(data.isEmpty())note(list,"Растения не найдены");for(Plant p:data.subList(0,Math.min(100,data.size())))productRow(list,p);if(data.size()>100)note(list,"Показаны первые 100. Уточните название.");},list);}
    private void hideKeyboard(View v){((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(v.getWindowToken(),0);v.clearFocus();}
    private static class Plant{boolean suggested;String name,url,image,price,nursery="";double minPrice;JSONArray priceList=new JSONArray();List<JSONObject> members=new ArrayList<>();Plant(JSONObject o,String canonical){name=canonical;url=o.optString("url");image=CatalogRules.productPhoto(o.optString("image"))?o.optString("image"):"";minPrice=o.optDouble("price",0);price=o.optString("priceText");if(price.isEmpty()&&o.optDouble("price",0)>0)price="от "+NumberFormat.getNumberInstance(RU).format(o.optDouble("price"))+" ₽";members.add(o);}}
    private String canonical(JSONObject row){String s=row.optString("name").trim();if(normalize(s).matches("туя (?:западная )?даника"))return "Туя западная Даника";if("22769".equals(row.optString("id")))return "Клён Гиннала";s=s.replaceFirst("(?iu)\\s*[,()]?\\s*форма\\s+(сфера на штамбе|шар|зонт|шпалера|арка|крыша|конус|куб|пирамида|спираль|штамб)\\s*\\)?$","").replaceFirst("(?iu)\\s+[(]?[cсpркk]\\s*-?\\s*\\d+(?:[.,]\\d+)?(?:\\s*[-–]\\s*[cсpркk]?\\s*\\d+(?:[.,]\\d+)?)?\\s*[)]?$","").replaceFirst("[\\s,(]+$","");return s.isEmpty()?row.optString("name"):s;}
    private List<Plant> find(String q)throws Exception{return find(q,true);}
    private List<Plant> find(String q,boolean full)throws Exception{
        String raw=normalize(q),converted=keyboard(raw);
        JSONArray rows=new JSONArray();boolean indexOk=false,liveOk=false;
        try{JSONArray cached=catalogIndex();for(int i=0;i<cached.length();i++){JSONObject o=cached.optJSONObject(i);if(o!=null)rows.put(o);}indexOk=true;}catch(Exception ignored){}
        String used=raw;boolean rawHit=false;
        for(int i=0;i<rows.length();i++){JSONObject o=rows.optJSONObject(i);if(o!=null&&CatalogRules.matches(raw,canonical(o))){rawHit=true;break;}}
        if(!rawHit&&!converted.equals(raw)&&raw.matches("(?i)[a-z\\s.,'\\[\\];-]+"))used=converted;
        // The static index is incomplete. Always supplement it with a real search.
        try{JSONArray live=liveSearch(used,full);if(live.length()==0&&!used.equals(raw))live=liveSearch(raw,full);for(int i=0;i<live.length();i++)rows.put(live.optJSONObject(i));liveOk=true;}catch(Exception ignored){}
        if(!indexOk&&!liveOk)throw new IOException("Каталог недоступен. Повторите поиск.");
        LinkedHashMap<String,Plant> groups=new LinkedHashMap<>();Set<String> urls=new HashSet<>();
        for(int i=0;i<rows.length();i++){JSONObject row=rows.optJSONObject(i);if(row==null)continue;String url=safeShop(row.optString("url"));if(url.isEmpty())continue;String name=canonical(row);if(!CatalogRules.matches(raw,name)&&!CatalogRules.matches(used,name)&&!CatalogRules.matches(raw,row.optString("name"))&&!CatalogRules.matches(used,row.optString("name")))continue;
            if(!urls.add(url))continue;String key=CatalogRules.key(name);Plant plant=groups.get(key);if(plant==null){plant=new Plant(row,name);groups.put(key,plant);}else{plant.members.add(row);double cost=row.optDouble("price",0);if(cost>0&&(plant.minPrice<=0||cost<plant.minPrice)){plant.minPrice=cost;plant.price="от "+NumberFormat.getNumberInstance(RU).format(cost)+" ₽";plant.url=row.optString("url");}if(plant.image.isEmpty())plant.image=checkedPhoto(row.optString("image"));}}
        final String rankedQuery=used;List<Plant> result=new ArrayList<>(groups.values());result.sort(Comparator.comparingInt((Plant p)->CatalogRules.sameName(p.name,raw)?0:CatalogRules.key(p.name).startsWith(CatalogRules.key(rankedQuery))?1:2).thenComparing(p->normalize(p.name)));return result;
    }
    private JSONArray liveSearch(String q,boolean full)throws Exception{
        String encoded=URLEncoder.encode(q,"UTF-8");JSONArray rows=new JSONArray();
        if(full){try{rows=parseLive(http(SHOP+"/search/?query="+encoded,null,false));}catch(Exception ignored){}}
        // AJAX returns suggestion markup, whose name is in a child div, not img alt.
        if(rows.length()==0)rows=parseLive(http(API+"/mobile/api/catalog?query="+encoded,null,false));return rows;
    }
    private JSONArray parseLive(String html)throws Exception{
        JSONArray rows=new JSONArray();org.jsoup.nodes.Document doc=Jsoup.parse(html,SHOP);
        for(Element e:doc.select("#product-list [itemscope][itemtype*=schema.org/Product], .list-search li:not(.all-results)")){
            Element a=e.selectFirst(".product_title a[href], .image_holder a[href], a.cover-container[href], a[href]");if(a==null)continue;
            Element im=e.selectFirst("img[itemprop=image], .image_holder img, img"),n=e.selectFirst("[itemprop=name]"),pr=e.selectFirst(".pricing .price, [itemprop=price], .price");
            if(n==null){Element pricing=e.selectFirst(".pricing");if(pricing!=null){Element details=pricing.parent();for(Element child:details.children())if(!child.hasClass("pricing")&&!child.text().trim().isEmpty()){n=child;break;}}}
            String name=n!=null?n.text().trim():im!=null?im.attr("alt").trim():a.text().trim(),url=safeShop(a.attr("href"));if(name.length()<2||url.isEmpty())continue;
            String img=im==null?"":im.hasAttr("data-src")?im.attr("data-src"):im.attr("src");String photo=img.isEmpty()?"":checkedPhoto(URI.create(SHOP+"/").resolve(img).toString());
            String priceText=pr==null?"":pr.text().trim();rows.put(json("name",name,"url",url,"image",photo,"priceText",priceText));
        }return rows;
    }
    private void productRow(LinearLayout list,Plant p){LinearLayout c=card(list);LinearLayout row=new LinearLayout(this);row.setGravity(Gravity.CENTER_VERTICAL);row.addView(imageView(p.image,fallback(p),false),new LinearLayout.LayoutParams(dp(84),dp(84)));LinearLayout copy=vertical();copy.setPadding(dp(10),0,0,0);add(copy,text(p.name,14,INK,true));if(!p.price.isEmpty())add(copy,text(p.price,14,DARK,true));add(copy,pill("Выбрать",WHITE,GREEN,()->product(p)));row.addView(copy,new LinearLayout.LayoutParams(0,-2,1));c.addView(row);c.setOnClickListener(v->product(p));}
    private String nurseryKey(String s){String n=CatalogRules.key(s);if(n.equals("империал г"))return "империал гарден";return n;}
    private void product(Plant p){frame("product",p.name);LinearLayout photo=card(body);photo.addView(fullImage(p.image,fallback(p)),new LinearLayout.LayoutParams(-1,-2));TextView caption=text(p.image.isEmpty()?(fallback(p).equals(CatalogRules.PLACEHOLDER)?"Фото растения отсутствует":"Иллюстрация категории"):"Фото растения",10,MUTED,false);caption.setGravity(Gravity.CENTER);caption.setPadding(0,dp(4),0,0);photo.addView(caption);final LinearLayout list=vertical();add(body,list);note(list,"Проверяем предложения и остатки…");async(()->{
        JSONArray out=new JSONArray();Set<String> seen=new HashSet<>();int failed=0;List<JSONObject> members=p.members;if(p.suggested){members=new ArrayList<>(p.members);try{for(Plant candidate:find(p.name,false))if(CatalogRules.sameName(candidate.name,p.name))members.addAll(candidate.members);}catch(Exception ignored){}}if(!p.nursery.isEmpty()){members=new ArrayList<>();for(Plant candidate:find(p.name,false))if(CatalogRules.sameName(candidate.name,canonical(json("name",p.name))))members.addAll(candidate.members);}Set<String> visited=new HashSet<>();for(JSONObject m:members){String url=safeShop(m.optString("url"));if(url.isEmpty()||!visited.add(url))continue;try{JSONObject reply=post("/mobile/api/offers",json("name",m.optString("name",p.name),"productUrl",url));JSONArray offers=reply.optJSONArray("offers");if(offers==null){failed++;continue;}if(!reply.optBoolean("searchComplete",true))failed++;for(int j=0;j<offers.length();j++){JSONObject o=offers.optJSONObject(j);if(o!=null&&(p.nursery.isEmpty()||nurseryKey(o.optString("nursery")).equals(nurseryKey(p.nursery)))&&CatalogRules.realId(o.optString("skuId"))&&CatalogRules.realId(o.optString("productId"))&&price(o)>0&&(!o.has("count")||o.isNull("count")||o.optInt("count")>0)&&seen.add(o.optString("skuId"))){o.put("image",p.image);out.put(o);}}}catch(Exception e){failed++;}}
        if(out.length()==0&&failed>0&&p.priceList.length()==0)throw new IOException("Не удалось проверить наличие. Повторите попытку.");return json("offers",out,"failed",failed);
    },result->{list.removeAllViews();if(result.optInt("failed")>0)note(list,"Часть предложений не загрузилась");JSONArray offers=result.optJSONArray("offers");if(offers==null||offers.length()==0){if(p.priceList.length()>0){note(list,"Прайс питомника · данные требуют подтверждения");for(int j=0;j<p.priceList.length();j++){JSONObject o=p.priceList.optJSONObject(j);if(o==null)continue;LinearLayout c=card(list);add(c,text(o.optString("nursery"),14,INK,true));note(c,(o.optString("height").isEmpty()?"Размер не указан":o.optString("height"))+" · "+o.optString("container"));note(c,o.isNull("count")?"Остаток уточняется":"По прайсу: "+o.optInt("count")+" шт.");add(c,text(format(price(o)),16,DARK,true));}note(list,"Покупка доступна после подтверждения актуального SKU.");}else note(list,"Доступных предложений нет");return;}showOfferFilters(list,offers);},list);}
    private void showOfferFilters(LinearLayout target,JSONArray offers){new OfferPicker(target,offers).render();}
    private class OfferPicker {
        final String[] fields={"nursery","container","height"},labels={"Питомник","Форма поставки","Размер"},any={"Все питомники","Любая","Все размеры"};
        final String[] filters={"","",""};
        final ArrayList<JSONObject> offers=new ArrayList<>();
        final LinearLayout target, purchase=vertical();
        JSONObject selected; int qty=1, visibleLimit=12; boolean expanded=false;
        OfferPicker(LinearLayout target,JSONArray source){
            this.target=target;
            for(int i=0;i<source.length();i++){JSONObject o=source.optJSONObject(i);if(o!=null)offers.add(o);}
            offers.sort(Comparator.comparingLong(o->price(o)));
            purchase.setBackgroundColor(WHITE);purchase.setPadding(dp(14),dp(8),dp(14),dp(8));purchase.setElevation(dp(4));
            root.addView(purchase,root.indexOfChild(nav),new LinearLayout.LayoutParams(-1,-2));
        }
        boolean matches(JSONObject o,int limit){return CatalogRules.matchesOffer(filters,new String[]{o.optString(fields[0]),o.optString(fields[1]),o.optString(fields[2])},limit);}
        ArrayList<String> choices(int i){LinkedHashSet<String> values=new LinkedHashSet<>();for(JSONObject o:offers)if(matches(o,i)){String s=o.optString(fields[i]);if(!s.isEmpty())values.add(s);}return new ArrayList<>(values);}
        void choose(int i){
            Dialog d=new Dialog(MainActivity.this);LinearLayout pane=vertical();pad(pane,14);pane.setBackground(box(WHITE,20));
            add(pane,text(labels[i],17,INK,true));ScrollView sc=new ScrollView(MainActivity.this);LinearLayout options=vertical();sc.addView(options);
            ArrayList<String> values=choices(i);values.add(0,"");
            for(String value:values){
                LinearLayout r=new LinearLayout(MainActivity.this);r.setGravity(Gravity.CENTER_VERTICAL);r.setMinimumHeight(dp(48));r.setPadding(dp(8),dp(5),dp(8),dp(5));
                boolean active=value.equals(filters[i]);if(active)r.setBackground(box(0xffe6f4ea,12));
                if(i==0&&!value.isEmpty()){r.addView(nurseryLogo(value),new LinearLayout.LayoutParams(dp(34),dp(34)));}
                TextView t=text(value.isEmpty()?any[i]:value,13,INK,active);t.setPadding(dp(8),0,dp(8),0);r.addView(t,new LinearLayout.LayoutParams(0,-2,1));
                if(active)r.addView(text("✓",18,GREEN,true));
                r.setOnClickListener(v->{filters[i]=value;for(int j=i+1;j<3;j++)filters[j]="";selected=null;qty=1;expanded=false;visibleLimit=12;d.dismiss();render();});options.addView(r);
            }
            pane.addView(sc,new LinearLayout.LayoutParams(-1,dp(Math.min(330,values.size()*52))));add(pane,pill("Закрыть",DARK,WHITE,d::dismiss));d.setContentView(pane);d.show();
            Window w=d.getWindow();if(w!=null){w.setBackgroundDrawableResource(android.R.color.transparent);w.setLayout(Math.min(dp(420),getResources().getDisplayMetrics().widthPixels-dp(32)),-2);}
        }
        void render(){
            target.removeAllViews();
            LinearLayout panel=vertical();panel.setBackground(outline(WHITE,16));panel.setPadding(dp(12),0,dp(12),0);add(target,panel);
            for(int i=0;i<3;i++){
                final int k=i;LinearLayout r=new LinearLayout(MainActivity.this);r.setGravity(Gravity.CENTER_VERTICAL);r.setMinimumHeight(dp(48));r.setPadding(0,dp(6),0,dp(6));
                TextView title=text(labels[i],12,MUTED,false);r.addView(title,new LinearLayout.LayoutParams(dp(112),-2));
                TextView value=text(filters[i].isEmpty()?any[i]:filters[i],12,INK,true);value.setGravity(Gravity.END);value.setMaxLines(2);r.addView(value,new LinearLayout.LayoutParams(0,-2,1));
                TextView arrow=text("⌄",20,GREEN,true);arrow.setPadding(dp(7),0,0,0);r.addView(arrow);r.setOnClickListener(v->choose(k));panel.addView(r);
                if(i<2){View line=new View(MainActivity.this);line.setBackgroundColor(LINE);panel.addView(line,new LinearLayout.LayoutParams(-1,dp(1)));}
            }
            ArrayList<JSONObject> visible=new ArrayList<>();for(JSONObject o:offers)if(matches(o,3))visible.add(o);
            if(selected==null||!visible.contains(selected)){selected=visible.isEmpty()?null:visible.get(0);qty=1;}
            if(!visible.isEmpty()){
                LinearLayout summary=new LinearLayout(MainActivity.this);summary.setGravity(Gravity.CENTER_VERTICAL);summary.addView(text("Цена "+(visible.size()>1?"от":""),13,MUTED,false),new LinearLayout.LayoutParams(0,-2,1));summary.addView(text(format(price(visible.get(0))),20,DARK,true));add(target,summary);
                add(target,text("Выбранное предложение",12,MUTED,false));
            }
            ArrayList<JSONObject> displayed=new ArrayList<>();if(selected!=null)displayed.add(selected);
            if(expanded)for(JSONObject o:visible)if(o!=selected&&displayed.size()<visibleLimit)displayed.add(o);
            for(JSONObject o:displayed){
                boolean active=o==selected;LinearLayout r=new LinearLayout(MainActivity.this);r.setGravity(Gravity.CENTER_VERTICAL);r.setPadding(dp(9),dp(9),dp(9),dp(9));
                GradientDrawable bg=box(active?0xfff0f9f2:WHITE,14);bg.setStroke(dp(active?2:1),active?GREEN:LINE);r.setBackground(bg);
                String nursery=o.optString("nursery","Питомник");r.addView(nurseryLogo(nursery),new LinearLayout.LayoutParams(dp(38),dp(38)));
                LinearLayout copy=vertical();copy.setPadding(dp(8),0,dp(5),0);copy.addView(text(nursery,12,INK,true));
                ArrayList<String> parts=new ArrayList<>();for(String key:new String[]{"height","girth","container"}){String s=o.optString(key);if(!s.isEmpty())parts.add(s);}
                if(!parts.isEmpty())copy.addView(text(String.join(" · ",parts),11,MUTED,false));copy.addView(text(o.isNull("count")?"Остаток уточняется":"В наличии: "+o.optInt("count")+" шт.",10,DARK,false));
                r.addView(copy,new LinearLayout.LayoutParams(0,-2,1));LinearLayout cost=vertical();cost.setGravity(Gravity.END);cost.addView(text(format(price(o)),13,DARK,true));if(active)cost.addView(text("✓",14,GREEN,true));r.addView(cost);
                r.setOnClickListener(v->{selected=o;qty=1;expanded=false;visibleLimit=12;render();});add(target,r);
            }
            if(visible.size()>1){
                if(expanded&&displayed.size()<visible.size())add(target,pill("Показать ещё · "+(visible.size()-displayed.size()),DARK,WHITE,()->{visibleLimit+=12;render();}));
                add(target,pill(expanded?"Свернуть предложения  ⌃":"Все предложения ("+visible.size()+")  ⌄",DARK,WHITE,()->{expanded=!expanded;visibleLimit=12;render();}));
            }
            if(visible.isEmpty())note(target,"Нет предложений с этими параметрами");updateBar();
        }
        int remaining(){if(selected==null)return 0;int max=selected.isNull("count")?999:Math.min(999,selected.optInt("count",999));for(int i=0;i<cart.length();i++){JSONObject item=cart.optJSONObject(i);if(item!=null&&item.optString("skuId").equals(selected.optString("skuId")))return CatalogRules.remainingStock(max,item.optInt("quantity"));}return cart.length()>=30?0:Math.max(0,max);}
        void updateBar(){
            purchase.removeAllViews();purchase.setVisibility(selected==null?View.GONE:View.VISIBLE);if(selected==null)return;
            int max=remaining();qty=Math.min(qty,Math.max(1,max));
            LinearLayout summary=new LinearLayout(MainActivity.this);summary.setGravity(Gravity.CENTER_VERTICAL);summary.addView(text(max==0?"Лимит в корзине":qty+" шт. · "+format(price(selected))+" / шт.",12,MUTED,false),new LinearLayout.LayoutParams(0,-2,1));summary.addView(text(format(price(selected)*qty),18,DARK,true));purchase.addView(summary);
            LinearLayout row=new LinearLayout(MainActivity.this);row.setGravity(Gravity.CENTER_VERTICAL);row.setPadding(0,dp(5),0,0);
            TextView minus=pill("−",DARK,WHITE,()->{if(qty>1){qty--;updateBar();}});minus.setPadding(0,0,0,0);row.addView(minus,new LinearLayout.LayoutParams(dp(42),dp(44)));
            TextView amount=text(String.valueOf(qty),14,INK,true);amount.setGravity(Gravity.CENTER);row.addView(amount,new LinearLayout.LayoutParams(dp(34),dp(44)));
            TextView plus=pill("+",DARK,WHITE,()->{if(qty<remaining()){qty++;updateBar();}});plus.setPadding(0,0,0,0);row.addView(plus,new LinearLayout.LayoutParams(dp(42),dp(44)));
            Button buy=btn("В корзину",()->{if(addToCart(selected,qty)){qty=1;updateBar();}else toast("Недостаточно остатка или неверное предложение");});buy.setEnabled(max>0);buy.setAlpha(max>0?1f:.5f);
            LinearLayout.LayoutParams bp=new LinearLayout.LayoutParams(0,dp(44),1);bp.leftMargin=dp(8);row.addView(buy,bp);purchase.addView(row);
        }
    }
    private View cartNotice;private void cartAdded(JSONObject o,int n){
        if(cartNotice!=null&&cartNotice.getParent() instanceof ViewGroup)((ViewGroup)cartNotice.getParent()).removeView(cartNotice);
        LinearLayout banner=new LinearLayout(this);banner.setGravity(Gravity.CENTER_VERTICAL);banner.setPadding(dp(12),dp(8),dp(12),dp(8));banner.setBackgroundColor(DARK);
        LinearLayout msg=vertical();msg.addView(text("✓  Добавлено в корзину",14,WHITE,true));msg.addView(text(o.optString("name")+" · "+n+" шт.",11,WHITE,false));banner.addView(msg,new LinearLayout.LayoutParams(0,-2,1));TextView action=pill("Открыть",DARK,WHITE,this::showCart);action.setPadding(dp(8),0,dp(8),0);banner.addView(action);
        LinearLayout host=root;int at=host.indexOfChild(scroll)+1;host.addView(banner,at,new LinearLayout.LayoutParams(-1,-2));cartNotice=banner;banner.announceForAccessibility("Добавлено в корзину "+n+" шт.");banner.postDelayed(()->{if(banner.getParent()==host)host.removeView(banner);if(cartNotice==banner)cartNotice=null;},4500);
    }
    private int cartCount(){int n=0;for(int i=0;i<cart.length();i++)n+=cart.optJSONObject(i).optInt("quantity");return n;}
    private boolean addToCart(JSONObject o,int n){if(n<1||!CatalogRules.realId(o.optString("skuId"))||!CatalogRules.realId(o.optString("productId"))||price(o)<=0)return false;int max=o.isNull("count")?999:Math.min(999,o.optInt("count",999));try{for(int j=0;j<cart.length();j++){JSONObject item=cart.getJSONObject(j);if(item.optString("skuId").equals(o.optString("skuId"))){int qty=item.optInt("quantity")+n;if(qty>max)return false;item.put("quantity",qty);saveCart();cartAdded(o,n);return true;}}if(n>max||cart.length()>=30)return false;JSONObject item=new JSONObject(o.toString());item.put("quantity",n);cart.put(item);saveCart();cartAdded(o,n);return true;}catch(Exception e){return false;}}
    private void saveCart(){getPreferences(0).edit().putString("native_cart",cart.toString()).apply();if(cartLabel!=null)cartLabel.setText(cartCount()>0?"Корзина ("+cartCount()+")":"Корзина");}
    private long total(){long cents=0;for(int i=0;i<cart.length();i++){JSONObject x=cart.optJSONObject(i);cents+=price(x)*x.optInt("quantity");}return cents;}
    private void showCart(){frame("cart","Корзина");if(cart.length()==0){note(body,"Корзина пока пуста");add(body,btn("Перейти к поиску",()->search("")));return;}for(int i=0;i<cart.length();i++){final int index=i;JSONObject x=cart.optJSONObject(i);LinearLayout c=card(body),r=new LinearLayout(this);r.setGravity(Gravity.CENTER_VERTICAL);Plant plant=new Plant(json("name",x.optString("name"),"image",x.optString("image")),x.optString("name"));r.addView(imageView(plant.image,fallback(plant),true),new LinearLayout.LayoutParams(dp(78),dp(90)));LinearLayout copy=vertical();copy.setPadding(dp(10),0,0,0);add(copy,text(plant.name,14,INK,true));note(copy,x.optString("nursery")+" · "+x.optString("height")+" · "+x.optString("container"));add(copy,text(format(price(x)*x.optInt("quantity")),16,DARK,true));note(copy,format(price(x))+" × "+x.optInt("quantity"));LinearLayout qty=new LinearLayout(this);qty.setGravity(Gravity.CENTER_VERTICAL);qty.addView(pill("−",DARK,WHITE,()->adjust(index,-1)),new LinearLayout.LayoutParams(dp(44),dp(40)));TextView num=text(String.valueOf(x.optInt("quantity")),13,INK,true);num.setGravity(Gravity.CENTER);qty.addView(num,new LinearLayout.LayoutParams(dp(32),-2));qty.addView(pill("+",DARK,WHITE,()->adjust(index,1)),new LinearLayout.LayoutParams(dp(44),dp(40)));add(copy,qty);r.addView(copy,new LinearLayout.LayoutParams(0,-2,1));TextView remove=text("×",24,MUTED,false);remove.setContentDescription("Удалить");remove.setPadding(dp(5),dp(10),dp(5),dp(10));remove.setOnClickListener(v->{cart.remove(index);saveCart();showCart();});r.addView(remove);c.addView(r);}LinearLayout summary=card(body);note(summary,"Товаров: "+cartCount());heading(summary,"Сумма "+format(total()));LinearLayout delivery=card(body);add(delivery,text("Доставка — после расчёта",14,INK,true));note(delivery,"Стоимость зависит от объёма растений, питомника и населённого пункта.");LinearLayout verifyStatus=vertical();add(body,verifyStatus);final Button next=btn("Оформить заказ",()->{});next.setOnClickListener(v->verifyBeforeCheckout(next,verifyStatus));add(body,next);}
    private static class CartCheck {
        final JSONArray refreshed=new JSONArray();
        final ArrayList<String> issues=new ArrayList<>(),changes=new ArrayList<>(),unknown=new ArrayList<>();
    }
    private CartCheck checkCart(JSONArray original)throws Exception{
        CartCheck check=new CartCheck();Map<String,JSONObject> responses=new HashMap<>();
        for(int i=0;i<original.length();i++){
            JSONObject old=original.getJSONObject(i);String name=old.optString("name","Растение");
            String url=safeShop(old.optString("productUrl"));
            if(url.isEmpty()){check.issues.add(name+": откройте карточку и добавьте позицию заново.");continue;}
            JSONObject reply=responses.get(url);
            if(reply==null){try{reply=post("/mobile/api/offers",json("name",name,"productUrl",url));responses.put(url,reply);}catch(Exception e){check.issues.add(name+": не удалось проверить цену и остаток.");continue;}}
            JSONArray offers=reply.optJSONArray("offers");JSONObject found=null;
            if(offers!=null)for(int j=0;j<offers.length();j++){
                JSONObject row=offers.optJSONObject(j);if(row!=null&&CatalogRules.exactSku(old.optString("productId"),old.optString("skuId"),row.optString("productId"),row.optString("skuId"))){found=row;break;}
            }
            if(found==null){check.issues.add(name+(reply.optBoolean("searchComplete",false)?": предложение больше недоступно.":": не удалось подтвердить предложение."));continue;}
            int qty=old.optInt("quantity");Integer count=found.isNull("count")?null:found.optInt("count");
            String issue=CatalogRules.cartStockIssue(price(found),count,qty);
            if(!issue.isEmpty()){check.issues.add(name+": "+issue);continue;}
            JSONObject updated=new JSONObject(found.toString());updated.put("quantity",qty);updated.put("image",old.optString("image"));check.refreshed.put(updated);
            if(price(old)!=price(found))check.changes.add(name+": "+format(price(old))+" → "+format(price(found))+" / шт.");
            if(count==null)check.unknown.add(name);
        }
        return check;
    }
    private void verifyBeforeCheckout(Button button,LinearLayout status){
        if(cart.length()==0)return;final String snapshot=cart.toString();final int requestEpoch=epoch;button.setEnabled(false);status.removeAllViews();note(status,"Проверяем цены и остатки в питомниках…");
        io.execute(()->{try{
            CartCheck check=checkCart(new JSONArray(snapshot));
            runOnUiThread(()->{
                if(epoch!=requestEpoch||isDestroyed()||!snapshot.equals(cart.toString()))return;
                status.removeAllViews();button.setEnabled(true);
                if(!check.issues.isEmpty()){for(String issue:check.issues)note(status,issue);note(status,"Исправьте корзину и повторите проверку.");return;}
                cart=check.refreshed;saveCart();
                if(!check.changes.isEmpty()){
                    new AlertDialog.Builder(this).setTitle("Цены обновились").setMessage(String.join("\n",check.changes)+"\n\nПроверьте новую сумму корзины.").setPositiveButton("ОК",(d,w)->showCart()).setOnCancelListener(d->showCart()).show();return;
                }
                if(!check.unknown.isEmpty()){
                    new AlertDialog.Builder(this).setTitle("Остатки уточняются").setMessage(String.join("\n",check.unknown)+"\n\nНаличие этих растений требует подтверждения питомниками.").setNegativeButton("Назад",null).setPositiveButton("Продолжить",(d,w)->checkout()).show();return;
                }
                checkout();
            });
        }catch(Exception e){runOnUiThread(()->{if(epoch!=requestEpoch||isDestroyed())return;button.setEnabled(true);status.removeAllViews();note(status,"Проверка не удалась. Корзина сохранена, попробуйте снова.");});}});
    }
    private void adjust(int i,int delta){try{JSONObject x=cart.getJSONObject(i);int q=x.optInt("quantity")+delta;if(q<1){cart.remove(i);}else if(q<=999&&(x.isNull("count")||q<=x.optInt("count",999)))x.put("quantity",q);else{toast("Достигнут доступный остаток");return;}saveCart();showCart();}catch(Exception ignored){}}
    private void checkout(){frame("checkout","Оформление");heading(body,"Сумма растений: "+format(total()));note(body,BuildConfig.ENABLE_ORDERS?"Доставка рассчитывается отдельно. Данные передаются OnlyFlora для оформления заказа.":"Тестовая сборка: реальные заказы отключены до проверки.");EditText name=field(body,"Имя",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_CAP_WORDS),phone=field(body,"Телефон",InputType.TYPE_CLASS_PHONE),city=field(body,"Населённый пункт",InputType.TYPE_CLASS_TEXT),addr=field(body,"Улица, дом",InputType.TYPE_CLASS_TEXT),email=field(body,"Электронная почта (необязательно)",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS),comment=field(body,"Комментарий",InputType.TYPE_CLASS_TEXT);LinearLayout status=vertical();add(body,status);
        add(body,btn("Подтвердить заказ",()->{if(ordering||cart.length()==0)return;String n=name.getText().toString().trim(),ph=phone.getText().toString().trim(),c=city.getText().toString().trim(),a=addr.getText().toString().trim(),em=email.getText().toString().trim();if(n.length()<2||ph.replaceAll("\\D","").length()<10||c.length()<2||a.length()<3||(!em.isEmpty()&&!android.util.Patterns.EMAIL_ADDRESS.matcher(em).matches())){toast("Проверьте контактные данные и адрес");return;}new AlertDialog.Builder(this).setTitle("Отправить заказ?").setMessage("Сумма растений "+format(total())+". Стоимость доставки будет рассчитана отдельно.").setNegativeButton("Отмена",null).setPositiveButton("Отправить",(d,w)->sendOrder(json("name",n,"phone",ph,"settlement",c,"address",a,"email",em,"comment",comment.getText().toString(),"items",cart),status)).show();}));}
    private void sendOrder(JSONObject payload,LinearLayout status){if(!BuildConfig.ENABLE_ORDERS){toast("В тестовой сборке реальные заказы отключены");return;}if(ordering)return;ordering=true;status.removeAllViews();note(status,"Отправляем заказ…");String key=UUID.nameUUIDFromBytes(payload.toString().getBytes(StandardCharsets.UTF_8)).toString();try{payload.put("requestId",key);}catch(Exception ignored){}io.execute(()->{try{JSONObject response=new JSONObject(http(API+"/mobile/api/orders",payload,true));if(!response.optBoolean("ok")||response.optString("orderId").isEmpty())throw new IOException("Сервер не подтвердил заказ");runOnUiThread(()->{ordering=false;cart=new JSONArray();saveCart();frame("cart","Заказ принят");heading(body,"Заказ № "+response.optString("orderId"));note(body,"Доставка будет рассчитана отдельно.");add(body,btn("На главную",this::home));});}catch(Exception e){runOnUiThread(()->{ordering=false;status.removeAllViews();failure(status,e);note(status,"Корзина сохранена");});}});}
    private void egor(){frame("egor","Подбор растений");heading(body,"Егор Григорьевич S");note(body,"Введите перечень растений с количеством или выберите фотографию.");EditText input=field(body,"Например: клён — 3 шт.",InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_MULTI_LINE);input.setMinLines(4);input.setText(lastText);attachmentLabel=text(selectedImage==null?"Фотография не выбрана":"Фотография выбрана",14,MUTED,false);add(body,attachmentLabel);add(body,btn("Выбрать фото",()->{lastText=input.getText().toString();Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT);intent.setType("image/*");intent.addCategory(Intent.CATEGORY_OPENABLE);startActivityForResult(intent,40);}));add(body,btn("Убрать фото",()->{selectedImage=null;attachmentLabel.setText("Фотография не выбрана");}));LinearLayout status=vertical();add(body,status);
        add(body,btn("Распознать список",()->{lastText=input.getText().toString().trim();Uri photo=selectedImage;if(photo==null&&lastText.isEmpty()){toast("Введите список или добавьте фото");return;}String query=lastText;status.removeAllViews();note(status,"Распознаём…");async(()->{if(photo==null)return post("/egor/api/parse",json("text",query));String mime=getContentResolver().getType(photo);if(!Arrays.asList("image/jpeg","image/png","image/webp").contains(mime))throw new IOException("Поддерживаются JPEG, PNG и WebP");byte[] b=read(getContentResolver().openInputStream(photo),5*1024*1024);return post("/egor/api/extract",json("image","data:"+mime+";base64,"+android.util.Base64.encodeToString(b,android.util.Base64.NO_WRAP)));},r->{status.removeAllViews();JSONArray lines=r.optJSONArray("lines");if(lines==null||lines.length()==0){note(status,"Растения не распознаны");return;}confirmLines(lines);},status);}));}
    @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==40&&result==RESULT_OK&&data!=null){selectedImage=data.getData();if(attachmentLabel!=null)attachmentLabel.setText("Фотография выбрана");}}
    private void confirmLines(JSONArray lines){frame("egor","Проверка списка");note(body,"Проверьте название и количество перед поиском.");List<EditText> names=new ArrayList<>(),qty=new ArrayList<>();for(int i=0;i<lines.length();i++){JSONObject line=lines.optJSONObject(i);if(line==null)continue;LinearLayout c=card(body);EditText n=field(c,"Растение",InputType.TYPE_CLASS_TEXT),q=field(c,"Количество",InputType.TYPE_CLASS_NUMBER);n.setText(line.optString("name"));q.setText(String.valueOf(line.optInt("quantity",1)));names.add(n);qty.add(q);}LinearLayout status=vertical();add(body,status);add(body,btn("Подобрать",()->{JSONArray checked=new JSONArray();try{for(int i=0;i<names.size();i++){int n=Integer.parseInt(qty.get(i).getText().toString());String name=names.get(i).getText().toString().trim();if(n<1||name.length()<2)throw new Exception();JSONObject item=new JSONObject(lines.getJSONObject(i).toString());item.put("name",name);item.put("quantity",n);checked.put(item);}}catch(Exception e){toast("Проверьте названия и количество");return;}status.removeAllViews();note(status,"Подбираем предложения…");async(()->verifyPlan(post("/egor/api/plan",json("lines",checked,"confirmed",true,"strategy","price"))),r->{plan=r;results();},status);}));}
    /** Recover only exact plants with confirmed sellable stock. Never choose an alternative automatically. */
    private JSONObject verifyPlan(JSONObject result)throws Exception{
        JSONArray rows=result.optJSONArray("rows");if(rows==null)return result;
        Map<String,Integer> allocated=new HashMap<>();
        for(int i=0;i<rows.length();i++){JSONObject row=rows.optJSONObject(i);if(row==null)continue;JSONArray a=row.optJSONArray("allocations");if(a==null)continue;for(int j=0;j<a.length();j++){JSONObject o=a.optJSONObject(j);if(o!=null)allocated.merge(o.optString("skuId"),o.optInt("quantity"),Integer::sum);}}
        int checked=0;boolean partial=false;
        for(int i=0;i<rows.length()&&checked<6;i++){
            JSONObject row=rows.optJSONObject(i);if(row==null||row.optInt("shortage")<=0)continue;JSONObject req=row.optJSONObject("request");if(req==null)continue;
            boolean specified=false;for(String f:new String[]{"height","age","girth","container","formType","nursery"})if(!req.optString(f,"").trim().isEmpty()&&!req.isNull(f))specified=true;
            if(specified)continue;
            int missing=row.optInt("shortage");String name=req.optString("name");if(name.isEmpty()||missing<1)continue;checked++;
            try{
                ArrayList<JSONObject> offers=new ArrayList<>();Set<String> urls=new HashSet<>(),skus=new HashSet<>();
                for(Plant plant:find(name,false))if(CatalogRules.sameName(plant.name,name))for(JSONObject m:plant.members){
                    String url=safeShop(m.optString("url"));if(url.isEmpty()||!urls.add(url)||urls.size()>8)continue;
                    JSONObject reply=post("/mobile/api/offers",json("name",m.optString("name",name),"productUrl",url));JSONArray live=reply.optJSONArray("offers");if(live==null||!reply.optBoolean("searchComplete",true)){partial=true;continue;}
                    for(int j=0;j<live.length();j++){JSONObject o=live.optJSONObject(j);if(o!=null&&CatalogRules.exactPlanCandidate(name,o.optString("name"),o.optString("productId"),o.optString("skuId"),price(o),o.isNull("count")?null:o.optInt("count"))&&skus.add(o.optString("skuId")))offers.add(o);}
                }
                offers.sort(Comparator.comparingLong(o->price(o)));JSONArray a=row.optJSONArray("allocations");if(a==null){a=new JSONArray();row.put("allocations",a);}
                Set<String> existing=new HashSet<>();for(int j=0;j<a.length();j++){JSONObject o=a.optJSONObject(j);if(o!=null)existing.add(o.optString("skuId"));}
                for(JSONObject o:offers){if(missing<=0)break;String sku=o.optString("skuId");if(existing.contains(sku))continue;int n=Math.min(missing,CatalogRules.remainingStock(o.optInt("count"),allocated.getOrDefault(sku,0)));if(n<=0)continue;JSONObject copy=new JSONObject(o.toString());copy.put("quantity",n);a.put(copy);allocated.merge(sku,n,Integer::sum);missing-=n;}
                row.put("shortage",missing);if(missing==0)row.put("status","found");
            }catch(Exception e){partial=true;}
        }
        long total=0;boolean complete=true;Set<String> suppliers=new HashSet<>();for(int i=0;i<rows.length();i++){JSONObject row=rows.optJSONObject(i);if(row==null)continue;if(row.optInt("shortage")>0)complete=false;JSONArray a=row.optJSONArray("allocations");if(a==null)continue;for(int j=0;j<a.length();j++){JSONObject o=a.optJSONObject(j);if(o==null)continue;total+=price(o)*o.optInt("quantity");suppliers.add(o.optString("nursery"));}}
        result.put("totalKopecks",total);result.put("supplierCount",suppliers.size());result.put("complete",complete);if(partial)result.put("searchComplete",false);return result;
    }
    private void results(){frame("result","Результат");if(plan==null){note(body,"Здесь появится результат подбора");add(body,btn("Подобрать растения",this::egor));return;}heading(body,"Итого: "+format(plan.optLong("totalKopecks")));note(body,"Питомников: "+plan.optInt("supplierCount"));if(!plan.optBoolean("searchComplete",true))note(body,"Часть предложений не удалось проверить.");JSONArray rows=plan.optJSONArray("rows");if(rows==null)return;for(int i=0;i<rows.length();i++){JSONObject r=rows.optJSONObject(i);if(r==null)continue;JSONObject req=r.optJSONObject("request");add(body,text(req==null?"Позиция":req.optString("name"),19,INK,true));if(r.optInt("shortage")>0)note(body,"Не найдено: "+r.optInt("shortage")+" шт.");JSONArray offers=r.optJSONArray("allocations");if(offers==null)offers=new JSONArray();for(int j=0;j<offers.length();j++){JSONObject o=offers.optJSONObject(j);if(o==null)continue;LinearLayout c=card(body);add(c,text(o.optString("name")+" · "+o.optInt("quantity")+" шт.",18,INK,true));note(c,o.optString("nursery")+" · "+o.optString("height")+" · "+o.optString("container"));add(c,text(format(price(o)*o.optInt("quantity")),18,GREEN,true));add(c,btn("Открыть растение",()->product(new Plant(json("name",o.optString("name"),"url",o.optString("productUrl"),"image",o.optString("image")),o.optString("name")))));add(c,btn("Добавить",()->{if(!addToCart(o,o.optInt("quantity")))toast("Предложение не добавлено");}));}JSONArray alternatives=r.optJSONArray("alternatives");if(r.optInt("shortage")>0&&alternatives!=null&&alternatives.length()>0){add(body,text("Возможные замены — отдельно",14,MUTED,true));for(int j=0;j<Math.min(5,alternatives.length());j++){JSONObject alt=alternatives.optJSONObject(j);if(alt==null)continue;LinearLayout c=card(body);add(c,text(alt.optString("name"),14,INK,true));note(c,alt.optString("reason","Не точная замена"));add(c,text(format(price(alt)),14,DARK,true));add(c,pill("Посмотреть растение",DARK,WHITE,()->product(new Plant(json("name",alt.optString("name"),"url",alt.optString("productUrl")),alt.optString("name")))));}}}add(body,btn("В корзину",this::showCart));}
    private void external(String url){startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));}
    @Override public void onBackPressed(){if(ordering){toast("Дождитесь результата отправки заказа");return;}if(screen.equals("product")&&lastNursery!=null)openNursery(lastNursery);else if(screen.equals("product"))search(lastQuery);else if(screen.equals("nursery"))nurseryList();else if(screen.equals("checkout"))showCart();else if(!screen.equals("home"))home();else super.onBackPressed();}
    @Override protected void onDestroy(){super.onDestroy();io.shutdownNow();images.shutdownNow();}
}
