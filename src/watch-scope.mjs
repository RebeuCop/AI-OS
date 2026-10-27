const HYPOTHESIS = /^H[1-4]$/;
const HIGHER_ONLY = /\b(?:higher education|universit(?:y|ies)|college students?|enseignement sup[eé]rieur|[eé]tudiants? universitaires?)\b/i;
const PRIMARY = /\b(?:primary school|elementary school|grade school|[ée]cole primaire|premier degr[eé]|cycle [123]|maternelle|[ée]l[eè]ves? du primaire)\b/i;
const ACTORS = /\b(?:teachers?|enseignants?|professeurs? des [ée]coles|parents?|famil(?:y|ies)|familles?|children|child|enfants?|pupils?|[ée]l[eè]ves?)\b/i;
const GENERATIVE_AI = /\b(?:generative ai|genai|g[eé]n[eé]rative|chatgpt|large language models?|llms?|agents? conversationnels?|intelligence artificielle)\b/i;
const SOCIAL_EDUCATION = /\b(?:usages?|practices?|appropriation|domestication|non[- ]?usages?|refus|resistan(?:ce|ces)|affordances?|scripts?|r[eé]gulations?|socialisation|in[eé]galit[eé]s?|school.family|[ée]cole.famille|coeducation|co[eé]ducation|homework|devoirs?|professionnalit[eé]|travail enseignant|legitimacy|l[eé]gitimit[eé])\b/i;
const FOUNDATIONAL = /\b(?:script|affordance|appropriation|domestication|non[- ]?usage|genre professionnel|configurations? familiales?|rapport [aà] l'[ée]cole|in[eé]galit[eé]s? scolaires?|coeducation|co[eé]ducation|relations? [ée]cole.familles?|l[eé]gitimit[eé] [ée]ducative|socialisation num[eé]rique|recherches? avec mineurs?|longitudinal|comparative?|entretien|[ée]chantillonnage)\b/i;
const OUT_OF_FIELD = /\b(?:medicine|medical|clinical|healthcare|sant[eé]|h[oô]pital|radiology|finance|marketing|cybersecurity|robotics benchmark|code generation)\b/i;

function clean(value, limit=6000){return String(value??'').replace(/\s+/g,' ').trim().slice(0,limit)}
function list(value){return Array.isArray(value)?value.map(item=>clean(typeof item==='string'?item:(item?.label||item?.name||''),200)).filter(Boolean):[]}
function keyOf(article){const doi=clean(article?.doi,300).toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,'').replace(/^doi:\s*/,'');if(doi)return 'doi:'+doi;const url=clean(article?.url,1000).toLowerCase().replace(/[?#].*$/,'').replace(/\/$/,'');if(url)return 'url:'+url;return 'title:'+clean(article?.title,600).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim()}

export function assessWatchArticle(article={}){
  const title=clean(article.title,600), hypotheses=list(article.linked_hypotheses).map(value=>value.toUpperCase()).filter(value=>HYPOTHESIS.test(value));
  const concepts=list(article.linked_concepts), tags=list(article.tags), interest=clean(article.thesis_interest,4000), summary=clean(article.public_summary||article.summary,5000), priority=clean(article.priority,20).toLowerCase();
  const corpus=[title,summary,interest,concepts.join(' '),tags.join(' ')].join(' ');
  const reasons=[];
  if(!title&&!article.doi&&!article.url)reasons.push('IDENTITE_ABSENTE');
  if(!hypotheses.length)reasons.push('HYPOTHESE_ABSENTE');
  if(interest.length<80)reasons.push('INTERET_TROP_VAGUE');
  if(!['high','medium'].includes(priority))reasons.push('PRIORITE_NON_ADMISSIBLE');
  const primary=PRIMARY.test(corpus),actors=ACTORS.test(corpus),ai=GENERATIVE_AI.test(corpus),social=SOCIAL_EDUCATION.test(corpus),foundational=FOUNDATIONAL.test(corpus);
  if(HIGHER_ONLY.test(corpus)&&!primary)reasons.push('ENSEIGNEMENT_SUPERIEUR_SEUL');
  if(OUT_OF_FIELD.test(corpus)&&!primary)reasons.push('SECTEUR_HORS_CHAMP');
  const direct=ai&&social&&(primary||actors);
  const conceptual=foundational&&concepts.length>0&&(actors||/m[eé]thod|sociolog|education|[ée]ducation/i.test(corpus));
  if(!direct&&!conceptual)reasons.push('LIEN_THEMATIQUE_INSUFFISANT');
  const score=Math.min(10,(direct?4:conceptual?4:0)+(primary?2:actors?1:0)+Math.min(2,hypotheses.length)+(interest.length>=180?1:0)+(priority==='high'?1:0));
  return {accepted:reasons.length===0&&score>=(direct?7:conceptual?6:10),score,reasons,hypotheses,kind:direct?'DIRECT':conceptual?'CONCEPTUEL':'HORS_CHAMP'};
}

export function filterWatchIntake(items,{maxItems=8}={}){
  const submitted=Array.isArray(items)?items:[];
  const seen=new Set(),duplicates=[],rejected=[],eligible=[];
  for(const article of submitted){const assessment=assessWatchArticle(article);const key=keyOf(article);if(seen.has(key)){duplicates.push({title:clean(article?.title,300),reason:'DOUBLON'});continue}seen.add(key);if(!assessment.accepted){rejected.push({title:clean(article?.title,300)||clean(article?.doi||article?.url,300),...assessment});continue}eligible.push({article,assessment})}
  eligible.sort((a,b)=>(a.article.priority==='high'?0:1)-(b.article.priority==='high'?0:1)||b.assessment.score-a.assessment.score||clean(a.article.title).localeCompare(clean(b.article.title),'fr'));
  const accepted=eligible.slice(0,Math.max(1,Math.min(12,Number(maxItems)||8))).map(item=>item.article),overflow=eligible.slice(accepted.length).map(item=>({title:clean(item.article.title,300),score:item.assessment.score,reason:'PLAFOND_HEBDOMADAIRE'}));
  return {accepted,summary:{submitted:submitted.length,accepted:accepted.length,rejected:rejected.length,duplicates:duplicates.length,overflow:overflow.length,max_items:maxItems,rejected_items:rejected.slice(0,20),duplicate_items:duplicates.slice(0,20),overflow_items:overflow.slice(0,20),policy:'V4_STRICT_H1_H4'}};
}
