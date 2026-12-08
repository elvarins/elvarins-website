// Smoke-test the exact production entrypoint declared in wrangler.jsonc.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {Miniflare,convertV4MiniflareOptions}=await import(process.env.ELVARINS_TEST_MINIFLARE||'miniflare');
const root=fileURLToPath(new URL('../',import.meta.url));
const modulePaths=[
 'store-worker.mjs','worker.mjs','shipping.mjs','shipping-offer.mjs','product-pages.mjs','product-presentation.mjs',
 'customer-ui.mjs','customer-api.mjs','fulfillment-portal.mjs','service-pages.mjs','supplier-storefront.mjs',
 'inquiry-notifications.mjs','checkout-api.mjs','bci-catalog.mjs','store-management.mjs','store-extensions.mjs',
 'store-labels.mjs','storefront-refresh.mjs','storefront-header.mjs','storefront-catalog.mjs','offer-polish.mjs',
 'template-pilot.mjs','template-pilot-assets.mjs','catalog/bci-inventory-1.mjs',
 'catalog/bci-inventory-2.mjs','catalog/bci-inventory-3.mjs'
];
// The local workerd version predates JSON import attributes. Keep the production
// sources intact while shimming only that syntax in this local smoke test.
const modules=await Promise.all(modulePaths.map(async path=>{
 let contents=await readFile(root+path,'utf8');
 if(path==='template-pilot.mjs'||path==='storefront-catalog.mjs')contents=contents.replace(/\s+with\s*\{\s*type:\s*['"]json['"]\s*\}/g,'');
 return {type:'ESModule',path:root+path,contents};
}));
modules.push({type:'ESModule',path:root+'template-pilot-products.json',contents:'export default '+await readFile(root+'template-pilot-products.json','utf8')});
const options={modules,compatibilityDate:process.env.ELVARINS_TEST_COMPAT_DATE||'2026-10-06',compatibilityFlags:['nodejs_compat'],d1Databases:['CUSTOMER_DB']};
const mf=new Miniflare(convertV4MiniflareOptions?convertV4MiniflareOptions(options):options);
const origin='https://elvarins.com';
try{
 const db=await mf.getD1Database('CUSTOMER_DB');
 for(const file of ['store-management.sql','store-extensions.sql']){
  for(const sql of (await readFile(root+file,'utf8')).split(';').map(x=>x.trim()).filter(Boolean))await db.prepare(sql).run();
 }
 const home=await mf.dispatchFetch(origin+'/');
 assert.equal(home.status,200);
 const html=await home.text();
 assert.match(html,/data-elv-refresh="home"/);
 assert.match(html, /class="department-hero-card showroom-toy" href="\/shop\?department=toys"/);
 assert.match(html, /href="\/shop\?department=toys"[^>]*>All toys<\/a>/);
 assert.match(html, /href="\/shop\?department=toys"[^>]*>Toys &amp; Collectibles<\/a>/);
 const toyDepartment=await mf.dispatchFetch(origin+'/shop?department=toys');
 assert.equal(toyDepartment.status,200);
 const toyHtml=await toyDepartment.text();
 assert.match(toyHtml, /<h1>Toys &amp; Collectibles<\/h1>/);
 const toySearch=toyHtml.match(/<form class="pilot-search"[\s\S]*?<\/form>/)?.[0]||'';
 assert.match(toySearch, /name="department" value="toys"/);
 assert.match(toySearch, /Search Toys &amp; Collectibles/);
 const allShop=await mf.dispatchFetch(origin+'/shop');
 const allSearch=(await allShop.text()).match(/<form class="pilot-search"[\s\S]*?<\/form>/)?.[0]||'';
 assert.match(allSearch, /name="q"/);
 assert.doesNotMatch(allSearch, /name="department"/);
 assert.match(toyHtml, /spider-man-brand-new-day-2-in-1-super-chompin-tank/);
 assert.doesNotMatch(toyHtml, /seachem-prime-water-conditioner/);
 assert.doesNotMatch(toyHtml, />Clear filters<\/a>/);
 const filtered=await mf.dispatchFetch(origin+'/shop?department=toys&q=transformers&min=999999&sort=low');
 const filteredHtml=await filtered.text();
 assert.match(filteredHtml, /No matching products/);
 const resets=[...filteredHtml.matchAll(/<a[^>]*href="([^"]+)"[^>]*>Clear filters<\/a>/g)].map(m=>m[1].replaceAll('&amp;','&'));
 assert.equal(resets.length,3);
 for(const reset of resets){
  const u=new URL(reset,origin);
  assert.deepEqual(Object.fromEntries(u.searchParams),{q:'transformers',department:'toys',sort:'low'});
 }
 const queryOnly=await mf.dispatchFetch(origin+'/shop?department=toys&q=zzzz-no-match');
 const queryHtml=await queryOnly.text();
 assert.match(queryHtml, /href="\/shop\?department=toys">Clear search<\/a>/);
 assert.doesNotMatch(queryHtml, />Clear filters<\/a>/);
 assert.match(html,/\/cart\.js\?v=cart-boundaries-20261202/);
 assert.match(html,/Free shipping <span>at \$149\+<\/span>/);
 assert.match(html,/shipping-offer-v1\.jpg/);
 assert.equal((html.match(/id="shipping-promo-dialog"/g)||[]).length,1);
 assert.doesNotMatch(html,/Sold by Elvarins/i);
 assert.match(html,/30 N Gould St STE R/);
 assert.doesNotMatch(html,/Registered business address/i);
 assert.match(html,/Availability confirmed before purchase/);
 assert.doesNotMatch(html,/>\s*In Stock\s*</i);

 const contact=await mf.dispatchFetch(origin+'/contact');
 assert.equal(contact.status,200);
 const contactHtml=await contact.text();
 assert.match(contactHtml,/<strong>Business correspondence<\/strong><br>30 N Gould St STE R/);
 assert.doesNotMatch(contactHtml,/Registered business address/i);

 const productPath='/products/transformers-age-of-the-primes-voyager-nexus-prime-hsg2001';
 const product=await mf.dispatchFetch(origin+productPath);
 assert.equal(product.status,200);
 const productHtml=await product.text();
 assert.match(productHtml,/class="pilot-product"/);
 assert.match(productHtml,/layout\.js\?v=8/);
 assert.match(productHtml,/layout\.css\?v=14/);
 const zoomLinks=[...productHtml.matchAll(/<a class="pilot-zoom-link" href="([^"]+)" aria-label="Enlarge photo (\d+) of (\d+)"[^>]*>[\s\S]*?<span class="pilot-enlarge-cue" aria-hidden="true">[\s\S]*? Enlarge photo<\/span><\/a>/g)];
 assert.deepEqual(zoomLinks.map(link=>[link[2],link[3]]),[['1','4'],['2','4'],['3','4'],['4','4']]);
 assert.equal(new Set(zoomLinks.map(link=>link[1])).size,4);
 for(const link of zoomLinks)assert.match(new URL(link[1],origin).pathname,/\.(?:jpg|webp|png)$/i);

 const lightbox=productHtml.match(/<dialog[^>]*id="pilot-zoom"[\s\S]*?<\/dialog>/)?.[0]||'';
 assert.match(lightbox,/aria-label="Close photo"/);
 assert.match(lightbox,/data-zoom-step="-1" aria-label="Previous photo"/);
 assert.match(lightbox,/data-zoom-step="1" aria-label="Next photo"/);
 assert.match(lightbox,/aria-live="polite"/);
 assert.match(productHtml,/data-in-stock="true">Availability confirmed before purchase/);
 assert.doesNotMatch(productHtml,/schema\.org\/InStock|>\s*In Stock\s*</i);
 assert.match(productHtml,/>\$54\.90</);
 assert.doesNotMatch(productHtml,/Sold by Elvarins/i);
 assert.match(productHtml,/data-elv-cart-add="HSG2001"/);

 const bci=await mf.dispatchFetch(origin+'/products/bci-000116043601');
 assert.equal(bci.status,200);
 const bciHtml=await bci.text();
 assert.match(bciHtml,/Availability confirmed before purchase/);
 assert.match(bciHtml,/Free standard U\.S\. shipping on orders of \$149\+/);
 assert.doesNotMatch(bciHtml,/>\s*In Stock\s*<|orders over \$49/i);

 const cart=await (await mf.dispatchFetch(origin+'/cart.js')).text();
 assert.match(cart,/aria-labelledby','elv-cart-title/);
 assert.match(cart,/<h2 id="elv-cart-title">Your shopping cart<\/h2>/);
 assert.match(cart,/remove\.setAttribute\('aria-label','Remove '\+p\.title\+' from cart'\)/);
 assert.match(cart,/launcher\.setAttribute\('aria-label','Open shopping cart, '\+count\+' item'\+\(count===1\?'':'s'\)\)/);
 assert.match(cart,/qty\.setAttribute\('aria-label','Quantity for '\+p\.title\+': '\+quantity\)/);
 assert.match(cart,/minus\.disabled=quantity<=1/);
 assert.match(cart,/plus\.disabled=quantity>=10/);
 assert.match(cart,/FREE_SHIPPING_CENTS=14900/);
 assert.match(cart,/Online payment is not available yet/);
 assert.doesNotMatch(cart,/\ninitProductReviews\(\);\n/);
 assert.match(cart,/className='elv-cart-item-title'/);
 assert.match(cart,/title.href=p.url/);
 const css=await (await mf.dispatchFetch(origin+'/storefront-compact.css')).text();
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
 assert.match(css,/data-stock-state="in"/);

 const photo=await mf.dispatchFetch(origin+'/media/storefront/shipping-offer-v1.jpg');
 assert.equal(photo.status,200);
 assert.equal(photo.headers.get('Content-Type'),'image/jpeg');
 assert.ok((await photo.arrayBuffer()).byteLength>10000);

 const state=await (await mf.dispatchFetch(origin+'/api/checkout')).json();
 assert.equal(state.available,false);
 assert.equal(state.freeShippingThresholdCents,14900);
 console.log('PASS: production storefront entrypoint, offer, product buy box, motion guard and checkout threshold');
}finally{await mf.dispose();}
