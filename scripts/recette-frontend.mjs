// Recette navigateur locale, uniquement avec le seed fictif de Passage.
// Installation de Playwright dans un dossier temporaire, voir docs/TESTING.md.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
const prefix=process.env.PASSAGE_PLAYWRIGHT_DIR;
assert(prefix,'Renseigner PASSAGE_PLAYWRIGHT_DIR avec le dossier où Playwright est installé');
const require=createRequire(resolve(prefix,'package.json'));
const {chromium,firefox,webkit}=require('playwright');
const moteur=process.env.PASSAGE_BROWSER||'chromium';
assert(['chromium','firefox','webkit'].includes(moteur),'Navigateur non autorisé');
const base=new URL(process.env.PASSAGE_WEB_URL||'http://127.0.0.1:3000');
assert(['127.0.0.1','localhost','[::1]'].includes(base.hostname),'Recette réservée à un environnement local fictif');
const folder=resolve(process.env.PASSAGE_SCREENSHOTS||'/tmp/passage-recette');
await mkdir(folder,{recursive:true});
const browser=await ({chromium,firefox,webkit}[moteur]).launch({headless:true});
const failures=[];
const a11y=process.env.PASSAGE_A11Y==='1'&&moteur==='chromium';
const axePath=a11y?require.resolve('axe-core/axe.min.js'):null;
async function newContext(){
  const ctx=await browser.newContext();
  if(axePath)await ctx.addInitScript({path:axePath});
  return ctx;
}
async function auditAccessibility(page,label){
  if(!a11y)return;
  await page.evaluate(()=>document.fonts.ready);
  const result=await page.evaluate(async()=>{
    if(!window.axe)throw Error('axe-core indisponible');
    const r=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']},resultTypes:['violations','incomplete']});
    const compact=items=>items.map(({id,impact,help,helpUrl,nodes})=>({id,impact,help,helpUrl,count:nodes.length,targets:nodes.map(n=>n.target)}));
    return {violations:compact(r.violations),incomplete:compact(r.incomplete)};
  });
  await writeFile(resolve(folder,'a11y-'+label+'.json'),JSON.stringify(result,null,2));
  console.log('Accessibilité '+label+' : '+result.violations.length+' règle(s) en échec, '+result.incomplete.length+' à vérifier manuellement.');
  if(result.violations.length)failures.push('Accessibilité '+label+' : '+result.violations.map(v=>v.id+' ('+v.count+')').join(', '));
}
// Les contours de l'espace responsable doivent être réellement gris (R=G=B).
async function auditNeutralBorders(page,label){
  const colored=await page.evaluate(()=>{
    const bad=[];
    for(const el of document.querySelectorAll('.rd-shell, .rd-shell *')){
      if(!(el instanceof HTMLElement)||!el.getClientRects().length)continue;
      const style=getComputedStyle(el);
      for(const side of ['Top','Right','Bottom','Left']){
        if(parseFloat(style['border'+side+'Width'])<=0||['none','hidden'].includes(style['border'+side+'Style']))continue;
        const color=style['border'+side+'Color'];
        const rgb=color.match(/[\d.]+/g)?.map(Number);
        if(rgb&&rgb.length>=3&&(rgb[3]??1)>0&&Math.max(...rgb.slice(0,3))!==Math.min(...rgb.slice(0,3)))
          bad.push(el.tagName+'.'+el.className+':'+side+' '+color);
      }
    }
    return [...new Set(bad)];
  });
  if(colored.length)failures.push(label+' : contours colorés '+colored.join(', '));
}
async function verifier(page,label){
  const dimensions=[[320,640],[375,812],[768,1024],[1024,768],[1440,900],[640,320],[812,375]];
  if(label==='responsable')dimensions.push([907,650]);
  for(const [width,height] of dimensions){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>document.fonts.ready);
    if(label==='responsable'){
      await page.evaluate(()=>{window.scrollTo(0,0);const sidebar=document.querySelector('.rd-sidebar');if(sidebar)sidebar.scrollTop=0;const nav=document.querySelector('.rd-sidebar nav');if(nav)nav.scrollTop=0;});
      await page.mouse.move(Math.floor(width/2),10);
    }
    const result=await page.evaluate(()=>{
      const overflows=document.documentElement.scrollWidth>innerWidth+1;
      const colored=[];
      for(const el of document.querySelectorAll('.rd-shell, .rd-shell *')){
        if(!(el instanceof HTMLElement)||!el.getClientRects().length)continue;
        const s=getComputedStyle(el);
        for(const side of ['Top','Right','Bottom','Left']){
          if(parseFloat(s['border'+side+'Width'])<=0||['none','hidden'].includes(s['border'+side+'Style']))continue;
          const c=s['border'+side+'Color'];
          const n=c.match(/[\d.]+/g)?.map(Number);
          if(n&&n.length>=3&&(n[3]??1)>0&&Math.max(...n.slice(0,3))-Math.min(...n.slice(0,3))>14)colored.push(el.tagName+':'+side);
        }
      }
      return {overflows,colored:[...new Set(colored)]};
    });
    const title=label+'-'+width+'x'+height;
    if(label==='responsable')await auditNeutralBorders(page,title);
    if(width===1440||width===375)await auditAccessibility(page,title);
    await page.screenshot({path:resolve(folder,title+'.png'),fullPage:true});
    if(result.overflows||result.colored.length)failures.push(title+': '+JSON.stringify(result));
    console.log(title,result.overflows||result.colored.length?'À corriger':'OK');
    if(label==='responsable'&&width<=700){
      const menu=page.getByRole('button',{name:'Ouvrir la navigation',exact:true});
      await menu.click();
      const navigation=page.getByRole('navigation',{name:'Rubriques Responsable'});
      await navigation.getByRole('button',{name:'Tableau de bord',exact:true}).waitFor();
      const menuOverflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
      if(menuOverflow)failures.push(title+': débordement menu ouvert');
      await page.getByRole('button',{name:'Fermer le menu'}).click();
    }
  }
}
try{
  const publicContext=await newContext();
  const p=await publicContext.newPage();
  await p.goto(new URL('/',base).href);await p.getByRole('heading',{name:'Bienvenue sur Passage'}).waitFor();
  await p.keyboard.press('Tab');
  assert(await p.evaluate(()=>{const el=document.activeElement;return !!el&&el!==document.body&&getComputedStyle(el).outlineStyle!=='none'}),'Focus clavier visible attendu');
  await verifier(p,'accueil');
  await p.goto(new URL('/badge/activation',base).href);await p.getByRole('heading',{name:'Activer mon badge'}).waitFor();
  await verifier(p,'activation');
  await publicContext.close();
  for(const [label,email,route,locator] of [
    ['responsable','responsable@demo.passage.test','/responsable','.rd'],
    ['agent','agent@demo.passage.test','/agent','.control-app'],
    ['parent-a','parent.a@demo.passage.test','/parent','.family-app'],
    ['parent-b','parent.b@demo.passage.test','/parent','.family-app']
  ]){
    const context=await newContext();
    const page=await context.newPage();
    await page.goto(new URL('/connexion',base).href);
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill('Passage2026!');
    await page.getByRole('button',{name:'Se connecter',exact:true}).click();
    await page.waitForURL(url=>url.pathname===route);
    if(label==='responsable')await page.getByRole('heading',{name:'Passages récents',exact:true}).waitFor();
    if(label==='agent')await page.getByRole('heading',{name:'Contrôle des passages'}).waitFor();
    if(label.startsWith('parent')){
      await page.getByRole('heading',{name:'Mes enfants'}).waitFor();
      assert.equal(await page.getByRole('navigation',{name:'Choisir un enfant'}).getByRole('button').count(),label==='parent-a'?2:3,'Nombre d’enfants autorisés');
    }
    await verifier(page,label);
    if(label==='responsable'){
      // Vérifier aussi la résolution native de la référence, pas uniquement le bureau large.
      await page.setViewportSize({width:907,height:650});
      await page.evaluate(()=>document.fonts.ready);
      const native=await page.evaluate(()=>{
        const rect=s=>document.querySelector(s).getBoundingClientRect();
        const stats=rect('.rd-kpis'),rail=rect('.rd-quick-actions'),sidebar=rect('.rd-sidebar'),card=rect('.rd-kpi'),calendar=rect('.rd-calendar'),registry=rect('.rd-passage-preview');
        return {top:stats.top,railTop:rail.top,statsRight:stats.right,railLeft:rail.left,sidebarWidth:sidebar.width,cardWidth:card.width,cardHeight:card.height,calendarTop:calendar.top,registryTop:registry.top,brandTop:rect('.rd-sidebar-brand').top,brandBottom:rect('.rd-sidebar-brand').bottom,activityHeight:rect('.rd-activity-card').height,navTextVisible:getComputedStyle(document.querySelector('.rd-nav-group button span')).display!=='none'};
      });
      assert(native.navTextVisible,'907 px : navigation avec libellés');
      assert(native.brandTop>=0&&native.brandBottom<=100,'907 px : marque visible');
      assert(native.sidebarWidth>=180&&native.sidebarWidth<=205,'907 px : menu lisible');
      assert(native.railTop>native.registryTop,'907 px : panneau secondaire sous le contenu métier');
      assert(native.cardWidth>=180,'907 px : cartes suffisamment larges');
      assert(native.cardHeight>=160,'907 px : cartes avec espace intérieur confortable');
      assert(native.calendarTop>native.top&&native.registryTop>native.calendarTop,'907 px : ordre des sections métier');
      console.log('OK responsable : composition aérée à 907 × 650.');
      await page.setViewportSize({width:1440,height:900});
      // La référence impose les trois zones visibles dès le premier écran.
      await page.getByRole('heading',{name:'Passages récents',exact:true}).waitFor();
      const composition=await page.evaluate(()=>{
        const r=selector=>document.querySelector(selector).getBoundingClientRect();
        const stats=r('.rd-kpis'),rail=r('.rd-quick-actions'),registry=r('.rd-passage-preview'),sidebar=r('.rd-sidebar');
        return {statsTop:stats.top+scrollY,railTop:rail.top+scrollY,registryTop:registry.top+scrollY,sidebar:sidebar.width,statsRight:stats.right,railLeft:rail.left,cardHeight:r('.rd-kpi').height,cardWidth:r('.rd-kpi').width}
      });
      assert(composition.statsTop<=105,'Les cartes doivent commencer immédiatement sous l’en-tête');
      assert(Math.abs(composition.statsTop-composition.railTop)<=10,'Cartes et actions rapides alignées');
      assert(composition.statsRight<composition.railLeft,'Trois colonnes distinctes');
      assert(composition.sidebar>=210&&composition.sidebar<=250,'Proportion de la navigation desktop');
      assert(composition.cardHeight>=170&&composition.cardHeight<=230,'Hauteur des cartes conforme à la référence transposée');
      assert(composition.cardWidth>=220&&composition.cardWidth<=320,'Largeur des cartes conforme à la grille de référence');
      assert(composition.registryTop<900,'Le registre doit suivre le calendrier sans compression');
      await page.getByRole('button',{name:'Filtres du tableau de bord',exact:true}).click();
      await page.getByLabel('Période des événements').selectOption('14');
      await page.getByRole('button',{name:'Terminer',exact:true}).click();
      await page.getByRole('button',{name:'Ajouter un élève',exact:true}).click();
      await page.waitForURL(u=>u.pathname==='/responsable/eleves');
      await page.getByRole('dialog',{name:'Inscrire un élève'}).waitFor();
      await auditAccessibility(page,'responsable-formulaire-eleve');
      await page.screenshot({path:resolve(folder,'responsable-formulaire-eleve-1440x900.png')});
      await page.getByRole('button',{name:'Fermer le détail'}).click();
      await page.getByRole('dialog').waitFor({state:'hidden'});
      await page.getByRole('button',{name:'Nouvel élève',exact:true}).click();
      await page.getByRole('dialog',{name:'Inscrire un élève'}).waitFor();
      await page.getByRole('button',{name:'Fermer le détail'}).click();
      await page.getByRole('dialog').waitFor({state:'hidden'});
      const registry=page.locator('.rd-registry').filter({has:page.getByRole('heading',{name:'Registre des élèves',exact:true})});
      const firstRecord=registry.locator('tbody .rd-row-link').first();
      const studentName=(await firstRecord.textContent()).trim();
      await firstRecord.click();
      const pupilDialog=page.getByRole('dialog',{name:studentName,exact:true});
      await pupilDialog.waitFor();
      await pupilDialog.getByRole('link',{name:'Associer un parent',exact:true}).click();
      const parentDialog=page.getByRole('dialog',{name:'Inviter un parent',exact:true});
      await parentDialog.waitFor();
      assert(await parentDialog.locator('select[name=student]').inputValue(),'L’élève est présélectionné depuis son dossier');
      await parentDialog.getByRole('button',{name:'Fermer le détail'}).click();
      await page.getByRole('navigation',{name:'Rubriques Responsable'}).getByRole('button',{name:'Élèves',exact:true}).click();
      await page.getByRole('dialog').waitFor({state:'hidden'});
      await registry.getByRole('checkbox',{name:'Sélectionner cette page'}).check();
      await registry.getByRole('button',{name:'Changer de classe',exact:true}).click();
      const selectionDialog=page.getByRole('dialog',{name:'Affecter plusieurs élèves',exact:true});
      await selectionDialog.waitFor();
      assert(await selectionDialog.locator('input[name=students]').count()>0,'La sélection du registre est reprise dans le formulaire');
      await selectionDialog.getByRole('button',{name:'Fermer le détail'}).click();
      await registry.getByRole('button',{name:'Tout désélectionner',exact:true}).click();
      const search=registry.getByRole('searchbox');
      const outlineBefore=await search.evaluate(el=>getComputedStyle(el).borderColor);
      await search.click();
      assert.equal(await search.evaluate(el=>getComputedStyle(el).outlineStyle),'none','Pas de contour au clic sur un champ');
      assert.equal(await search.evaluate(el=>getComputedStyle(el).borderColor),outlineBefore,'Bordure stable au clic');
      await page.keyboard.press('Tab');
      assert(await page.evaluate(()=>{const el=document.activeElement;return el?.closest('.rd-shell')&&getComputedStyle(el).outlineStyle!=='none'}),'Focus clavier conservé');

      await search.fill('aucun-resultat-'+randomUUID());
      await registry.getByText('Aucun résultat à afficher.',{exact:true}).waitFor();
      await registry.getByRole('button',{name:'Effacer la recherche'}).click();
      assert.equal(await search.inputValue(),'','Effacement de la recherche');
      await registry.getByRole('button',{name:'Suivant',exact:true}).click();
      await registry.getByText(/^Page 2 sur /).waitFor();
      await registry.getByRole('button',{name:'Précédent',exact:true}).click();
      await registry.getByText(/^Page 1 sur /).waitFor();
      // Import réel depuis le formulaire : l'aperçu ne doit pas créer de dossier.
      const csvRef='NAV-CSV-'+randomUUID();
      await page.getByRole('button',{name:'Importer des élèves (CSV)',exact:true}).click();
      const csvDialog=page.getByRole('dialog',{name:'Import CSV',exact:true});
      await csvDialog.getByLabel('Fichier CSV').setInputFiles({name:'test.csv',mimeType:'text/csv',buffer:Buffer.from('matricule;nom;classe\n'+csvRef+';Élève CSV recette;Classe CSV recette')});
      await csvDialog.getByRole('button',{name:'Vérifier le fichier',exact:true}).click();
      await csvDialog.getByRole('button',{name:'Importer 1 élèves',exact:true}).waitFor();
      await csvDialog.getByRole('button',{name:'Importer 1 élèves',exact:true}).click();
      await csvDialog.waitFor({state:'hidden'});
      await registry.getByRole('searchbox').fill(csvRef);
      await registry.getByText(csvRef,{exact:true}).waitFor();
      await page.reload();
      await registry.getByRole('searchbox').fill(csvRef);
      await registry.getByText(csvRef,{exact:true}).waitFor();
      await registry.getByRole('button',{name:'Effacer la recherche'}).click();
      // Captures et débordements des registres, sur bureau et téléphone.
      for(const [rubrique,slug,titre] of [
        ['Élèves','eleves','Registre des élèves'],
        ['Classes','classes','Classes de l’établissement'],
        ['Badges','badges','Registre des badges'],
        ['Passages','passages','Passages reçus'],
        ['Anomalies','anomalies','Anomalies détectées'],
        ['Parents','parents','Parents rattachés à l’établissement'],
        ['Agents','agents','Agents de contrôle'],
        ['Points de contrôle','controles',null],
        ['Appareils des agents','terminaux','Terminaux enregistrés'],
        ['Planning et itinéraires','itineraires',null],
        ['Exceptions','exceptions','Exceptions des 32 derniers jours'],
        ['Notifications','rapports',null],
        ['Rapports et synthèses','syntheses','Historique des synthèses des 32 derniers jours'],
        ['Paramètres','parametres','Établissement']
      ]){
        await page.setViewportSize({width:1440,height:900});
        const parentLabel={classes:'Élèves',parents:'Élèves',agents:'Paramètres',controles:'Planning et itinéraires',exceptions:'Planning et itinéraires',terminaux:'Paramètres',rapports:'Rapports et synthèses'}[slug];
        await page.getByRole('navigation',{name:'Rubriques Responsable'}).getByRole('button',{name:parentLabel??rubrique,exact:true}).click();
        if(parentLabel)await page.getByRole('navigation',{name:'Sous-rubriques'}).getByRole('button',{name:rubrique,exact:true}).click();
        await page.waitForURL(u=>u.pathname==='/responsable/'+slug);
        if(['eleves','classes','parents','parametres','agents','terminaux','itineraires','controles','exceptions','syntheses','rapports'].includes(slug)){
          const tabs=page.getByRole('navigation',{name:'Sous-rubriques'});
          await tabs.getByRole('button',{name:rubrique,exact:true}).waitFor();
          await tabs.locator('button[aria-current="page"]').waitFor();
          assert.equal(await tabs.locator('button[aria-current="page"]').count(),1,'Une seule sous-rubrique active');
          const contrast=await tabs.getByRole('button').evaluateAll(buttons=>{
            const luminance=rgb=>{const values=rgb.match(/\d+(?:\.\d+)?/g).slice(0,3).map(x=>{const n=Number(x)/255;return n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4});return 0.2126*values[0]+0.7152*values[1]+0.0722*values[2]};
            return buttons.map(b=>{const css=getComputedStyle(b),fg=luminance(css.color),bg=luminance(css.backgroundColor);return {label:b.textContent,ratio:(Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05)}})
          });
          assert(contrast.every(c=>c.ratio>=4.5),'Sous-rubriques : contraste texte insuffisant '+JSON.stringify(contrast));
        }
        if(titre)await page.getByRole('heading',{name:titre,exact:true}).waitFor();
        else await page.locator('.gestion-intro h2').waitFor();
        if(!['passages','anomalies','parametres','terminaux','rapports'].includes(slug)){
          const actions=page.getByRole('group',{name:'Actions de la rubrique'});
          assert(await actions.getByRole('button').count()>0,slug+' : actions disponibles en haut');
          assert.equal(await page.locator('.rd-form-trigger').count(),0,slug+' : aucun doublon en bas');
          const before=await page.evaluate(()=>{
            const actions=document.querySelector('.rd-page-actions');
            const registry=document.querySelector('.rd-registry,.rd-route-list');
            return !registry||!!(actions.compareDocumentPosition(registry)&Node.DOCUMENT_POSITION_FOLLOWING);
          });
          assert(before,slug+' : actions avant le registre dans le DOM');
          const titles=await actions.getByRole('button').allTextContents();
          const primaryTitles={eleves:'Inscrire un élève',classes:'Créer une classe',parents:'Inviter un parent',agents:'Inviter un agent',badges:'Préparer des fiches d’activation',controles:'Créer un point de contrôle',terminaux:'Enregistrer un terminal',itineraires:'Configurer un itinéraire',exceptions:'Déclarer une exception',rapports:'Plafond quotidien des notifications',syntheses:'Produire une synthèse'};
          for(let i=0;i<titles.length;i++){
            const labels={'Changer la classe de plusieurs élèves':'Affecter plusieurs élèves','Historique des classes':'Historique des affectations','Importer des élèves (CSV)':'Import CSV','Retirer un parent d’un élève':'Retirer un lien parental','Ajouter une photo':'Portrait de référence','Modifier un badge':'État d’un badge','Bloquer l’accès au badge':'Révoquer l’accès élève','Vérifier les passages':'Vérifier la chronologie','Activer la vérification par photo':'Activer le contrôle visuel'};
            const title=i===0&&primaryTitles[slug]?primaryTitles[slug]:labels[titles[i].trim()]??titles[i].trim();
            await actions.getByRole('button').nth(i).click();
            const dialog=page.getByRole('dialog',{name:title,exact:true});
            await dialog.waitFor();
            await dialog.getByRole('button',{name:'Fermer le détail'}).click();
            await dialog.waitFor({state:'detached'});
            await page.waitForFunction(()=>document.querySelectorAll('dialog[open]').length===0);
            await page.waitForFunction(()=>!new URL(location.href).searchParams.has('action'));
          }
        }
        if(slug==='exceptions'){
          const action=page.getByRole('button',{name:'Nouvelle exception',exact:true});
          await action.click();
          const dialog=page.getByRole('dialog',{name:'Déclarer une exception',exact:true});
          await dialog.waitFor();
          assert.equal(await dialog.getByLabel('Élève').count(),0,'Jour férié : aucun élève sélectionnable');
          await dialog.getByLabel('Motif').selectOption('EXCUSED_ABSENCE');
          const student=dialog.getByLabel('Élève');
          await student.waitFor();
          assert.equal(await student.getAttribute('required'),'','Absence justifiée : élève obligatoire');
          await dialog.getByLabel('Motif').selectOption('EARLY_EXIT');
          assert.equal(await dialog.getByLabel('Élève').getAttribute('required'),'','Sortie anticipée : élève obligatoire');
          await dialog.getByLabel('Motif').selectOption('HOLIDAY');
          assert.equal(await dialog.getByLabel('Élève').count(),0,'Jour férié après changement de motif : aucun élève sélectionnable');
          await dialog.getByRole('button',{name:'Fermer le détail'}).click();
          await dialog.waitFor({state:'detached'});
          await page.waitForFunction(()=>document.querySelectorAll('dialog[open]').length===0);
          await page.waitForFunction(()=>!new URL(location.href).searchParams.has('action'));
        }
        if(slug==='terminaux'){
          await page.getByRole('button',{name:'Actualiser les demandes',exact:true}).waitFor();
          await page.getByRole('combobox',{name:'Autorisation',exact:true}).selectOption('pending');
          await page.getByRole('combobox',{name:'Autorisation',exact:true}).selectOption('');
        }
        if(slug==='parametres'){
          await page.getByRole('button',{name:'Modifier le plafond',exact:true}).click();
          const settings=page.getByRole('dialog',{name:'Plafond quotidien des notifications',exact:true});
          await settings.waitFor();await settings.getByRole('button',{name:'Fermer le détail'}).click();
        }
        if(slug==='passages'){
          await page.getByRole('combobox',{name:'Mode',exact:true}).selectOption('MANUAL');
          await page.getByRole('button',{name:'Réinitialiser',exact:true}).click();
          assert.equal(await page.getByRole('combobox',{name:'Mode',exact:true}).inputValue(),'','Réinitialisation des filtres');
        }
        for(const [width,height] of [[1440,900],[375,812]]){
          await page.setViewportSize({width,height});
          await page.evaluate(()=>document.fonts.ready);
          await page.evaluate(()=>window.scrollTo(0,0));
          assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),slug+' : pas de débordement horizontal à '+width+' px');
          await auditNeutralBorders(page,'responsable-'+slug+'-'+width+'x'+height);
          await auditAccessibility(page,'responsable-'+slug+'-'+width+'x'+height);
          await page.screenshot({path:resolve(folder,'responsable-'+slug+'-'+width+'x'+height+'.png')});
        }
      }
      await page.setViewportSize({width:1440,height:900});
      await page.getByRole('navigation',{name:'Rubriques Responsable'}).getByRole('button',{name:'Tableau de bord',exact:true}).click();
      await page.getByRole('heading',{name:'Calendrier des passages'}).waitFor();
      await page.getByRole('button',{name:'Jour',exact:true}).click();
      await page.getByRole('button',{name:'Semaine',exact:true}).click();
      console.log('OK responsable : action rapide et vues du calendrier.');
    }
    if(label.startsWith('parent')){
      await page.goto(new URL('/parent?enfant=ffffffff-ffff-4fff-8fff-ffffffffffff',base).href);
      await page.getByRole('heading',{name:'Enfant indisponible'}).waitFor();
      assert.equal(await page.locator('.family-student').count(),0,'Aucune donnée enfant hors sélection');
    }
    await context.close();
  }
  if(process.argv.includes('--auth')){
    assert.equal(process.env.PASSAGE_TEST_WRITE,'1','Inscription navigateur réservée à une base fictive');
    const {root,login,rpc,request}=await import('./lib/http-local.mjs');
    const {lienConfirmation}=await import('./lib/mailpit-local.mjs');
    const ctx=await newContext();const page=await ctx.newPage();
    const email='navigateur-'+randomUUID()+'@example.com',password='Passage!'+randomUUID(),school='École navigateur '+randomUUID().slice(0,8);
    let token;
    try{
      await page.goto(new URL('/connexion',base).href);
      await page.locator('input[name=email]').fill('parent.a@demo.passage.test');
      await page.locator('input[name=password]').fill('Passage2026!');
      await page.getByRole('button',{name:'Se connecter',exact:true}).click();
      await page.waitForURL(u=>u.pathname==='/parent');
      await page.getByRole('button',{name:'Déconnexion'}).click();
      await page.waitForURL(u=>u.pathname==='/connexion');
      await page.goto(new URL('/inscription',base).href);
      await page.locator('input[name=email]').fill(email);
      await page.locator('input[name=password]').fill(password);
      await page.locator('input[name=nom]').fill('Responsable fictif');
      await page.locator('input[name=ecole]').fill(school);
      await page.getByRole('button',{name:'Continuer',exact:true}).click();
      await page.getByRole('heading',{name:'Confirmez votre adresse e-mail',exact:true}).waitFor();
      await page.getByRole('status').filter({hasText:'Confirmez votre adresse e-mail, puis revenez ici'}).waitFor();
      // Lien opaque : aucune URL de confirmation ne doit apparaître dans les logs.
      try{
        await page.goto(await lienConfirmation(email,root));
        await page.waitForURL(u=>u.pathname==='/inscription'&&!u.hash.includes('access_token'));
        await page.locator('input[name=email]').waitFor({state:'detached'});
      }catch{throw Error('Confirmation navigateur ou reprise après déconnexion impossible')}
      await page.locator('input[name=nom]').fill('Responsable fictif');
      await page.locator('input[name=ecole]').fill(school);
      await page.getByRole('button',{name:'Continuer',exact:true}).click();
      await page.waitForURL(u=>u.pathname==='/responsable');await page.locator('.rd').first().waitFor();
      console.log('OK navigateur : inscription, Mailpit, reprise après déconnexion et espace responsable.');
      token=await login(email,password);
      const cls=await rpc(token,'creer_classe',{p_nom:'Classe navigateur'});
      const student=await rpc(token,'creer_eleve',{p_reference:'NAV-1',p_nom:'Élève fictif',p_classe:cls});
      // Vérifier que le rendu React ne transforme pas une valeur métier en HTML.
      const payload='<img src=x onerror="window.__passageXss=1">';
      await rpc(token,'creer_eleve',{p_reference:'NAV-XSS',p_nom:payload,p_classe:cls});
      await page.reload();
      await page.locator('.rd').first().waitFor();
      await page.setViewportSize({width:1440,height:900});
      await page.emulateMedia({reducedMotion:'no-preference'});
      const kpi=page.locator('.rd-kpi-value strong').first();
      await kpi.waitFor();
      assert.equal(await kpi.textContent(),'2','Effectif initial de la nouvelle école');
      await page.evaluate(()=>{
        window.__passageAnimations=0;
        const original=Element.prototype.animate;
        Element.prototype.animate=function(...args){if(this.matches('.rd-kpi-value .rd-animated-value'))window.__passageAnimations++;return original.apply(this,args)};
      });
      const autreClasse=await rpc(token,'creer_classe',{p_nom:'Autre classe navigateur'});
      await rpc(token,'creer_eleve',{p_reference:'NAV-OTHER',p_nom:'Autre élève fictif',p_classe:autreClasse});
      await page.getByRole('button',{name:'Actualiser les données',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('.rd-kpi-value strong')?.textContent==='3'&&window.__passageAnimations>0);
      await page.emulateMedia({reducedMotion:'reduce'});
      const avant=await page.evaluate(()=>window.__passageAnimations);
      await page.getByRole('button',{name:'Filtres du tableau de bord',exact:true}).click();
      await page.getByLabel('Classe',{exact:true}).selectOption(cls);
      await page.getByLabel('Période des événements').selectOption('1');
      await page.getByRole('button',{name:'Terminer',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('.rd-kpi-value strong')?.textContent==='2');
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await page.evaluate(()=>window.__passageAnimations),avant,'Aucune animation des valeurs en mouvement réduit');
      await page.emulateMedia({reducedMotion:'no-preference'});
      console.log('OK supervision : actualisation réelle, filtre du jour et animation respectant le mouvement réduit.');
      await page.getByRole('navigation',{name:'Rubriques Responsable'}).getByRole('button',{name:'Élèves',exact:true}).click();
      const liste=page.locator('.rd-registry').filter({has:page.getByRole('heading',{name:'Registre des élèves',exact:true})});
      await liste.getByText(payload,{exact:false}).waitFor();
      assert.equal(await liste.locator('img[src="x"]').count(),0,'La charge doit rester du texte');
      assert.equal(await page.evaluate(()=>window.__passageXss),undefined,'Aucun script injecté exécuté');
      console.log('OK XSS : charge réellement affichée comme texte dans la liste des élèves');
      // La réponse 202 est simulée ici uniquement pour tester le comportement UI.
      await page.getByRole('navigation',{name:'Rubriques Responsable'}).getByRole('button',{name:'Rapports et synthèses',exact:true}).click();
      await page.getByRole('button',{name:'Nouvelle synthèse',exact:true}).click();
      const form=page.getByRole('dialog').locator('form');
      await form.locator('select[name=class]').selectOption(cls);
      await form.locator('input[name=day]').fill('2026-11-27');
      let calls=0;
      const pattern='**/functions/v1/generer_synthese';
      await page.route(pattern,async route=>{
        calls++;
        await route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({etat:'EN_COURS',message:'Une synthèse identique est déjà en cours.'})});
      });
      try{
        await form.evaluate(f=>{f.requestSubmit();f.requestSubmit()});
        await page.getByRole('dialog').getByText(/Une synthèse identique est en cours/).waitFor();
        assert.equal(calls,1,'Une double soumission ne doit pas lancer deux appels');
        assert.equal(await page.getByRole('alert').count(),0,'HTTP 202 est un état en cours, pas une erreur');
      }finally{await page.unroute(pattern)}
      console.log('OK interface : synthèse en cours et double soumission (réponse 202 simulée)');
      const activations=await rpc(token,'generer_activations_badges',{p_eleves:[student],p_reemission:false});
      await page.goto(new URL('/responsable/badges',base).href);
      const badgeRegistry=page.locator('.rd-registry').filter({has:page.getByRole('heading',{name:'Registre des badges',exact:true})});
      await badgeRegistry.getByRole('searchbox').fill('Élève fictif');
      const generated=badgeRegistry.locator('tbody tr').filter({hasText:'Élève fictif'});
      await generated.getByText('En attente d’activation',{exact:true}).waitFor();
      await page.reload();
      await badgeRegistry.getByRole('searchbox').fill('Élève fictif');
      await generated.getByText('En attente d’activation',{exact:true}).waitFor();
      assert.equal(await generated.count(),1,'Badge toujours enregistré après rechargement');
      await generated.getByRole('button',{name:'Voir le badge'}).click();
      await page.getByRole('button',{name:'Générer un nouveau PIN',exact:true}).waitFor();
      assert.equal(await page.locator('.gestion-pin').count(),0,'Aucun PIN récupérable après rechargement');
      await page.getByRole('button',{name:'Fermer le détail'}).click();
      const studentContext=await newContext();
      try{
        const badge=await studentContext.newPage();await badge.goto(new URL('/badge',base).href);
        await badge.locator('input[name=pin]').waitFor();
        assert.equal(await badge.locator('form input').count(),1,'Seul le champ PIN existe');
        assert.equal('activation_token' in activations[0],false,'Le responsable ne reçoit aucun second secret');
        await badge.locator('input[name=pin]').fill(activations[0].activation_pin);
        await badge.getByRole('button',{name:'Activer mon badge',exact:true}).click();
        await badge.locator('.badge-qr svg').waitFor();
        assert.equal(await badge.getByRole('img',{name:'Badge numérique personnel à présenter à un agent'}).count(),1,'Le QR doit disposer d’un nom accessible');
        await auditAccessibility(badge,'eleve-badge-actif');
        await badge.getByRole('button',{name:'Fermer mon accès'}).click();
        await badge.getByRole('heading',{name:'Activer mon badge'}).waitFor();
      }catch{throw Error('Activation, affichage du QR ou fermeture élève dans le navigateur impossible')}
      finally{await studentContext.close()}
      // Exercice du cycle de vie depuis la fiche, sans formulaire générique.
      await page.reload();
      await badgeRegistry.getByRole('searchbox').fill('Élève fictif');
      const currentBadge=generated.filter({has:page.getByText('Actif',{exact:true})});
      await currentBadge.getByRole('button',{name:'Voir le badge'}).click();
      const detail=page.getByRole('dialog',{name:'Badge de Élève fictif',exact:true});
      await detail.waitFor();
      page.once('dialog',d=>d.accept());
      await detail.getByRole('button',{name:'Suspendre',exact:true}).click();
      await detail.waitFor({state:'hidden'});
      await generated.getByText('Suspendu',{exact:true}).waitFor();
      await generated.getByRole('button',{name:'Voir le badge'}).click();
      page.once('dialog',d=>d.accept());
      await detail.getByRole('button',{name:'Réémettre le badge',exact:true}).click();
      await detail.waitFor({state:'hidden'});
      await generated.getByText('Révoqué',{exact:true}).waitFor();
      await generated.getByText('Actif',{exact:true}).waitFor();
      await page.reload();
      await badgeRegistry.getByRole('searchbox').fill('Élève fictif');
      await generated.getByText('Révoqué',{exact:true}).waitFor();
      await generated.getByText('En attente d’activation',{exact:true}).waitFor();
      assert.equal(await generated.count(),2,'Ancien badge révoqué, nouveau badge persistant');
      console.log('OK navigateur : activation, suspension, réémission, historique persistant.');
    }finally{if(token)await request('/auth/v1/logout?scope=local',{token,method:'POST',allowError:true}).catch(()=>{});await ctx.close()}
  }
}finally{await browser.close()}
assert.equal(failures.length,0,failures.join('\n'));
console.log('Contrôles navigateur terminés. Les captures doivent encore être relues. Aucun scan caméra ni scénario physique n’est prouvé.');
