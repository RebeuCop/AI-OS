const STOPWORDS=new Set('a au aux avec ce ces dans de des du elle en et est il la le les leur lui mais ne nos notre nous ou par pas pour que qui sa se ses son sur un une vos votre vous être entre vers comme plus moins'.split(' '));
const clean=(value,limit=6000)=>String(value??'').trim().slice(0,limit);
const list=(value,limit=40)=>Array.isArray(value)?value.map(item=>clean(item,500)).filter(Boolean).slice(0,limit):[];
const normalize=value=>clean(value,8000).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const tokens=value=>new Set(normalize(value).split(' ').filter(token=>token.length>2&&!STOPWORDS.has(token)));
const overlap=(a,b)=>{const left=tokens(a),right=tokens(b);let score=0;for(const token of left)if(right.has(token))score+=1;return score};
const passageStatus=(report,passage)=>{
  const confirmed=new Set(report?.human_verification?.confirmed_passage_ids||[]);
  if(confirmed.has(passage?.id))return 'VERIFIED_HUMAN';
  return clean(passage?.verification_level||report?.robot_verification?.status||report?.verification_level||'UNVERIFIED',80);
};

function scoreProposal(concept,report,passage,file){
  const name=normalize(concept.name),aliases=[...list(concept.linked_concepts),...list(concept.linked_hypotheses)];
  const reportConcepts=list(report?.thesis_relevance?.concepts).join(' ');
  const passageText=[passage?.quote,passage?.quote_fr,passage?.relevance,passage?.relevance_fr].filter(Boolean).join(' ');
  const exactInConcepts=normalize(reportConcepts).includes(name),exactInPassage=normalize(passageText).includes(name);
  const directOverlap=overlap(concept.name,`${reportConcepts} ${passageText} ${file?.linked_concepts?.join(' ')||''}`);
  const aliasOverlap=aliases.reduce((sum,alias)=>sum+Math.min(2,overlap(alias,`${reportConcepts} ${passageText}`)),0);
  const hypothesisOverlap=list(concept.linked_hypotheses).filter(item=>list(file?.linked_hypotheses).includes(item)||normalize(JSON.stringify(report?.thesis_relevance?.hypothesis_links||[])).includes(normalize(item))).length;
  const pageBonus=passage?.page!==null&&passage?.page!==undefined&&String(passage.page).trim()?5:0;
  const humanBonus=passageStatus(report,passage)==='VERIFIED_HUMAN'?10:0;
  const score=Math.min(100,(exactInConcepts?38:0)+(exactInPassage?30:0)+Math.min(24,directOverlap*8)+Math.min(12,aliasOverlap*3)+Math.min(10,hypothesisOverlap*5)+pageBonus+humanBonus);
  return {score,reasons:[exactInConcepts?'concept explicit dans le rapport':'',exactInPassage?'notion explicite dans le passage':'',directOverlap?`${directOverlap} terme(s) commun(s)`: '',hypothesisOverlap?`lien avec ${hypothesisOverlap} hypothèse(s)`: '',pageBonus?'page localisée':'',humanBonus?'passage déjà relu humainement':''].filter(Boolean)};
}

export function createLearningSourceConsolidator({learningProvider,libraryProvider,reportProvider,conceptUpdater}){
  if(!learningProvider||!libraryProvider||!reportProvider||!conceptUpdater)throw new Error('dépendances de consolidation incomplètes');
  let cache={at:0,value:null};
  function build({refresh=false}={}){
    if(!refresh&&cache.value&&Date.now()-cache.at<60_000)return cache.value;
    const learning=learningProvider(),library=libraryProvider(),files=(library.files||[]).filter(file=>file.asset_kind==='scientific_source'&&file.canonical_source!==false&&file.report_id);
    const reportEntries=[];
    for(const file of files){try{const report=reportProvider(file.report_id);reportEntries.push({file,report})}catch{}}
    const concepts=(learning.concepts||[]).map(concept=>{
      const proposals=[];
      if(concept.source?.status!=='VERIFIED')for(const {file,report} of reportEntries){
        for(const passage of (Array.isArray(report.evidence_passages)?report.evidence_passages.slice(0,80):[])){
          const rank=scoreProposal(concept,report,passage,file);if(rank.score<24)continue;
          proposals.push({
            id:`${file.report_id}:${clean(passage.id,160)}`,concept_id:concept.id,score:rank.score,reasons:rank.reasons,
            evidence_status:passageStatus(report,passage),report_id:file.report_id,passage_id:clean(passage.id,160),
            title:clean(report.source?.name||file.name,700),authors:list(report.bibliographic_identity?.authors||file.authors,20),year:clean(report.bibliographic_identity?.year||file.year,20),
            page:passage.page??null,quote:clean(passage.quote,5000),quote_fr:clean(passage.quote_fr||passage.translation_fr,5000),relevance:clean(passage.relevance_fr||passage.relevance,2400),
            reader_url:`/lecteur-document?report=${encodeURIComponent(file.report_id)}&passage=${encodeURIComponent(clean(passage.id,160))}`,
            report_url:`/rapport?id=${encodeURIComponent(file.report_id)}`
          });
        }
      }
      proposals.sort((a,b)=>b.score-a.score||Number(Boolean(b.page))-Number(Boolean(a.page)));
      return {id:concept.id,name:concept.name,kind:concept.kind,current_source_status:concept.source?.status||'UNVERIFIED',proposals:proposals.slice(0,6)};
    });
    const value={generated_at:new Date().toISOString(),concepts,summary:{concepts:concepts.length,with_proposals:concepts.filter(item=>item.proposals.length).length,proposals:concepts.reduce((sum,item)=>sum+item.proposals.length,0),reports_scanned:reportEntries.length},policy:{matching_is_inference:true,automatic_verified_forbidden:true,adoption_status:'PARTIAL',human_source_check_required:true}};
    cache={at:Date.now(),value};return value;
  }
  function adopt({concept_id,proposal_id,human_confirmation=false}={}){
    if(human_confirmation!==true)throw new Error('confirmation humaine requise pour rattacher la proposition');
    const state=learningProvider(),concept=(state.concepts||[]).find(item=>item.id===clean(concept_id,120));if(!concept)throw new Error('notion introuvable');
    const bucket=build({refresh:true}).concepts.find(item=>item.id===concept.id),proposal=bucket?.proposals.find(item=>item.id===clean(proposal_id,300));if(!proposal)throw new Error('proposition introuvable ou devenue obsolète');
    const item=conceptUpdater({
      ...concept,source_status:'PARTIAL',source_id:`${proposal.report_id}:${proposal.passage_id}`,source_title:proposal.title,
      source_author:proposal.authors.join(', '),source_page:proposal.page===null?'':String(proposal.page),source_passage:proposal.quote,
      source_doi:concept.source?.doi||'',source_url:'',
      aios_explanation:concept.aios_explanation,personal_definition:concept.personal_definition,verified_definition:concept.verified_definition,
      linked_hypotheses:concept.linked_hypotheses,linked_concepts:concept.linked_concepts
    });
    cache={at:0,value:null};
    return {success:true,concept:item,proposal,warning:'Appui PARTIAL uniquement. Ouvrez le passage et vérifiez-le avant toute citation ou validation scientifique.'};
  }
  return {build,adopt};
}
