// Articulation déterministe passage -> concept -> hypothèse.
//
// Ce module ne « comprend » ni ne valide une hypothèse. Il exige plusieurs
// indices présents dans la citation exacte, conserve leur libellé et marque
// toujours la relation comme INFERENCE. Les formulations de H1-H4 et leurs
// conditions de réfutation viennent du projet de recherche V4.

const PROFILES={
  H1:{groups:[['script','scenario d usage','concepteur','affordance'],['ecart','detournement','appropriation','adaptation','specialisation','usage effectif','non-usage','refus'],['tache','assistant','substitut','conversationnel','generaliste']],counter:['conforme au script','usage generaliste','usage conversationnel','sans specialisation','pas a des fins scolaires']},
  H2:{groups:[['prescription','institution','norme','regle commune','cadre d usage'],['absence','sans coordination','non coordonne','pluralite','heterogene','privee','informel'],['equipe','conseil d ecole','discussion','enseignant parent','concertation']],counter:['regles communes explicites','discussion en equipe','conseil d ecole regulier','echanges structures','cadre partage']},
  H3:{groups:[['differenciation sociale','inegalite','milieu social','socioeconom','capital culturel'],['famille','parent','rapport a l ecole','legitimite','mediation parentale'],['equipement','fracture numerique','familiarite technique','age des parents']],counter:['d abord l equipement','seulement l equipement','sans effet du milieu','sans variation sociale','familiarite technique explique']},
  H4:{groups:[['ecole famille','enseignant parent','coeducation','famille et ecole'],['frontiere','role educatif','division du travail educatif','legitimite','responsabilite'],['attente','tension','desaccord','confrontation','negociation']],counter:['sans enjeu de legitimite','comme un dictionnaire','comme une calculatrice','aucune tension','outil neutre']},
};

const CATEGORY_PROFILES={
  methodology:{label:'Méthodologie',groups:[['methode','methodologie','protocole','dispositif d enquete'],['entretien','entretien semi directif','questionnaire','observation','focus group'],['echantillon','echantillonnage','population','terrain','corpus','recrutement'],['donnee','codage','analyse thematique','analyse qualitative','analyse quantitative','triangulation'],['consentement','anonymisation','saturation','variable','indicateur']],strong:['entretien semi directif','dispositif d enquete','analyse thematique','analyse qualitative','analyse quantitative','strategie d echantillonnage']},
  problematic:{label:'Problématique',groups:[['problematique','question de recherche','question centrale','objet de recherche'],['probleme','enjeu','tension','contradiction','paradoxe','angle mort','lacune'],['relation','mecanisme','articulation','transformation','causalite','processus'],['pourquoi','comment','dans quelle mesure'],['professionnalite','pratique','usage','representation','peur','appropriation','legitimite','prescription']],strong:['question de recherche','question centrale','objet de recherche','angle mort','dans quelle mesure']},
};

function norm(value){return String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').replace(/\s+/g,' ').trim()}
function exactHits(text,terms){const source=` ${norm(text)} `;return terms.filter(term=>source.includes(` ${norm(term)} `))}
function hypothesisOverlap(text,hypothesis){const stop=new Set(['dans','avec','pour','sans','entre','comme','cette','leurs','sont','plus','moins','elle','elles','celui','celle','ainsi','generative','ecole','primaire']);const tokens=norm(`${hypothesis.title} ${hypothesis.statement}`).split(' ').filter(token=>token.length>4&&!stop.has(token));const source=new Set(norm(text).split(' '));return [...new Set(tokens.filter(token=>source.has(token)))].slice(0,8)}

function assessCategories(candidate={}){
  const quote=String(candidate.source?.quote||''),context=`${candidate.relevance||''} ${(candidate.suggested_concepts||[]).join(' ')}`;
  return Object.entries(CATEGORY_PROFILES).map(([bucket,profile])=>{
    const grouped=profile.groups.map(group=>exactHits(quote,group)).filter(group=>group.length);
    const anchors=[...new Set(grouped.flat())].slice(0,10);
    const strong=exactHits(quote,profile.strong);
    const contextHits=profile.groups.flatMap(group=>exactHits(context,group));
    const recommended=strong.length>0||grouped.length>=2;
    const raw=grouped.length*18+Math.min(30,anchors.length*6)+Math.min(16,strong.length*8)+Math.min(8,contextHits.length*2);
    const score=anchors.length?(recommended?Math.min(92,Math.max(52,raw)):Math.min(49,raw)):0;
    const reason=anchors.length
      ? `Le passage contient les indices exacts « ${anchors.join(' », « ')} »${strong.length?', dont une formulation méthodologiquement ou problématiquement forte':''}.`
      : 'Aucun indice textuel suffisamment précis ne justifie ce classement.';
    return {bucket,label:profile.label,status:'INFERENCE',score,recommended,matched_anchors:anchors,reason,limit:'Indice de fonction dans la thèse fondé sur le passage exact : il aide au rangement, mais ne constitue pas une validation scientifique.'};
  });
}

export function articulateCandidate(candidate={},hypothesisState={}){
  const quote=String(candidate.source?.quote||''),context=`${candidate.relevance||''} ${(candidate.suggested_concepts||[]).join(' ')}`;
  const definitions=new Map((hypothesisState.hypotheses||[]).map(item=>[item.id,item])),links=[],assessments=[];
  for(const [id,profile] of Object.entries(PROFILES)){
    const hypothesis=definitions.get(id);if(!hypothesis)continue;
    const groupHits=profile.groups.map(group=>exactHits(quote,group)).filter(group=>group.length);
    const contextHits=profile.groups.flatMap(group=>exactHits(context,group));
    const counterHits=exactHits(quote,profile.counter);
    const overlap=hypothesisOverlap(quote,hypothesis);
    const strongPhrase=groupHits.some(group=>group.some(term=>norm(term).includes(' ')));
    const supportQualifies=groupHits.length>=2||(!counterHits.length&&groupHits.length>=1&&strongPhrase&&overlap.length>=1);
    const qualifies=supportQualifies||counterHits.length>0;
    const indicativeScore=qualifies?0:Math.min(49,groupHits.length*14+Math.min(16,overlap.length*4)+Math.min(9,contextHits.length*3));
    if(!qualifies){assessments.push({hypothesis:id,label:hypothesis.title,status:'INFERENCE',score:indicativeScore,recommended:false,reason:indicativeScore?`Quelques termes se recoupent (${overlap.slice(0,4).join(', ')||contextHits.slice(0,4).join(', ')}), mais il manque plusieurs indices concordants dans le passage exact.`:'Aucun indice textuel suffisamment précis ne relie ce passage à cette hypothèse.',limit:'Indice d’affinité textuelle uniquement : ce pourcentage n’est ni une probabilité, ni une validation scientifique.'});continue}
    const supportScore=supportQualifies?Math.min(82,groupHits.length*24+Math.min(18,overlap.length*4)+Math.min(10,contextHits.length*2)):0;
    const counterScore=counterHits.length?Math.min(82,counterHits.length*34+Math.min(14,overlap.length*3)):0;
    const relationType=counterScore&&supportScore?'MIXED':counterScore?'CHALLENGES':'SUPPORTS';
    const score=Math.max(supportScore,counterScore);
    const anchors=[...new Set(groupHits.flat())].slice(0,8);
    const link={hypothesis:id,label:hypothesis.title,role:hypothesis.role,status:'INFERENCE',relation_type:relationType,score,confidence:score>=70?'forte':score>=52?'modérée':'prudente',matched_anchors:anchors,counter_anchors:counterHits,concepts:(candidate.suggested_concepts||[]).slice(0,6),reason:`Le passage contient ${anchors.length?`les indices exacts « ${anchors.join(' », « ')} »`:'un indice de réfutation'}${overlap.length?` et recoupe la formulation par « ${overlap.join(' », « ')} »`:''}.`,limit:'Rapprochement lexical et conceptuel : il signale une piste de lecture, mais ne démontre pas l’hypothèse.',counterpoint:counterHits.length?`Objection repérée dans le passage : « ${counterHits.join(' », « ')} ». Considérer ce passage comme contre-preuve potentielle.`:`Condition à rechercher pour éprouver le lien : ${hypothesis.refutation||'aucune condition de réfutation disponible.'}`,source:{passage_id:candidate.source?.passage_id||'',page:candidate.source?.page??null,quote}};links.push(link);assessments.push({hypothesis:id,label:hypothesis.title,status:'INFERENCE',score,recommended:true,relation_type:relationType,reason:link.reason,limit:link.limit});
  }
  links.sort((a,b)=>b.score-a.score||a.hypothesis.localeCompare(b.hypothesis));
  assessments.sort((a,b)=>b.score-a.score||a.hypothesis.localeCompare(b.hypothesis));
  const categories=assessCategories(candidate);
  return {status:'INFERENCE',links:links.slice(0,2),assessments,categories,discarded_links:Math.max(0,links.length-2),policy:{max_links:2,exact_passage_required:true,multiple_indicators_required:true,human_validation_required:true,model_consensus_is_evidence:false},hypothesis_source:hypothesisState.source_file||null};
}

export function articulateReport(report={},hypothesisState={}){
  const concepts=report.thesis_relevance?.concepts||[],byHypothesis=new Map(),passages=[];
  for(const passage of report.evidence_passages||[]){
    const articulation=articulateCandidate({source:{passage_id:passage.id,page:passage.page??null,quote:passage.quote||''},relevance:passage.relevance||'',suggested_concepts:concepts},hypothesisState);
    passages.push({passage_id:passage.id,page:passage.page??null,...articulation});
    for(const link of articulation.links){const current=byHypothesis.get(link.hypothesis);if(!current||link.score>current.score)byHypothesis.set(link.hypothesis,link)}
  }
  const links=[...byHypothesis.values()].sort((a,b)=>b.score-a.score||a.hypothesis.localeCompare(b.hypothesis)).slice(0,2);
  return {version:2,status:'INFERENCE',links,passages,policy:{maximum_document_links:2,passage_grounded:true,human_validation_required:true,automatic_proof:false},hypothesis_source:hypothesisState.source_file||null};
}

export const __test={exactHits,hypothesisOverlap,norm};
