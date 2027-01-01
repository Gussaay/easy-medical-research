#!/usr/bin/env bash
# How many paediatric papers exist, and how many can the library use? Counts only
# (Europe PMC search hitCount, PubMed/PMC esearch count); downloads no papers.
set -uo pipefail
q() { curl -s --max-time 90 -G "https://www.ebi.ac.uk/europepmc/webservices/rest/search" --data-urlencode "query=$1" --data-urlencode "format=json" --data-urlencode "pageSize=1" --data-urlencode "resultType=idlist" | jq -r '.hitCount // "?"'; }
es() { sleep 1; curl -s --max-time 90 -G "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi" --data-urlencode "db=$1" --data-urlencode "term=$2" --data-urlencode "retmode=json" --data-urlencode "retmax=0" | jq -r '.esearchresult.count // "?"'; }
row() { echo "COUNT {\"what\":\"$1\",\"n\":\"$2\"}"; }
T='(TITLE:child* OR TITLE:infant* OR TITLE:neonat* OR TITLE:newborn* OR TITLE:paediatric* OR TITLE:pediatric* OR TITLE:adolescen*)'
Y='PUB_YEAR:[2010 TO 2026]'
CC='(LICENSE:"cc by" OR LICENSE:"cc0")'
TYPES='(PUB_TYPE:"review" OR PUB_TYPE:"systematic review" OR PUB_TYPE:"practice guideline" OR PUB_TYPE:"guideline" OR PUB_TYPE:"randomized controlled trial" OR PUB_TYPE:"meta-analysis")'
row "EPMC paediatric in title, 2010-2026" "$(q "$T AND $Y")"
row "EPMC same, open access" "$(q "$T AND $Y AND OPEN_ACCESS:y")"
row "EPMC same, CC BY or CC0" "$(q "$T AND $Y AND $CC")"
row "EPMC same, CC BY-NC" "$(q "$T AND $Y AND LICENSE:\"cc by-nc\"")"
row "EPMC same, CC BY/CC0, reviews+guidelines+trials+meta" "$(q "$T AND $Y AND $CC AND $TYPES")"
row "EPMC same, CC BY/CC0, Africa/LMIC" "$(q "$T AND $Y AND $CC AND (ABSTRACT:Africa OR ABSTRACT:Sudan OR ABSTRACT:\"low-income\" OR ABSTRACT:\"middle-income\" OR ABSTRACT:LMIC)")"
row "EPMC same, abstract only (not open access)" "$(q "$T AND $Y AND HAS_ABSTRACT:y AND OPEN_ACCESS:n")"
P='(child[mh] OR infant[mh] OR adolescent[mh])'
row "PubMed child/infant/adolescent MeSH, 2010-2026" "$(es pubmed "$P AND 2010:2026[dp]")"
row "PubMed same, free full text" "$(es pubmed "$P AND 2010:2026[dp] AND free full text[sb]")"
row "PubMed same, reviews+guidelines+RCT+meta" "$(es pubmed "$P AND 2010:2026[dp] AND (review[pt] OR systematic review[pt] OR guideline[pt] OR practice guideline[pt] OR randomized controlled trial[pt] OR meta-analysis[pt])")"
row "PubMed same, reviews+guidelines+RCT+meta, free full text" "$(es pubmed "$P AND 2010:2026[dp] AND free full text[sb] AND (review[pt] OR systematic review[pt] OR guideline[pt] OR practice guideline[pt] OR randomized controlled trial[pt] OR meta-analysis[pt])")"
row "PMC paediatric in title, 2010-2026, open access subset" "$(es pmc "(child*[ti] OR infant*[ti] OR neonat*[ti] OR newborn*[ti] OR paediatric*[ti] OR pediatric*[ti] OR adolescen*[ti]) AND 2010:2026[pdat] AND open access[filter]")"
row "PMC same, CC BY or CC0 licence" "$(es pmc "(child*[ti] OR infant*[ti] OR neonat*[ti] OR newborn*[ti] OR paediatric*[ti] OR pediatric*[ti] OR adolescen*[ti]) AND 2010:2026[pdat] AND (cc by license[filter] OR cc0 license[filter])")"
# Phase 2 sizing (1 Jan 2027): what phase 1 did not take.
LMIC='(ABSTRACT:Africa OR ABSTRACT:Sudan OR ABSTRACT:"low-income" OR ABSTRACT:"middle-income" OR ABSTRACT:LMIC)'
REST="$T AND $Y AND $CC AND NOT ($TYPES OR $LMIC)"
row "PHASE2 CC BY/CC0 not taken by phase 1" "$(q "$REST")"
row "PHASE2 same, with abstract" "$(q "$REST AND HAS_ABSTRACT:y")"
row "PHASE2 same, 2020-2026" "$(q "$T AND PUB_YEAR:[2020 TO 2026] AND $CC AND NOT ($TYPES OR $LMIC)")"
row "PHASE2 same, cohort or cross-sectional in abstract, 2020-2026" "$(q "$T AND PUB_YEAR:[2020 TO 2026] AND $CC AND NOT ($TYPES OR $LMIC) AND (ABSTRACT:cohort OR ABSTRACT:\"cross-sectional\")")"
