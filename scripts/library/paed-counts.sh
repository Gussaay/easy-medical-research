#!/usr/bin/env bash
# How many paediatric papers exist, and how many can the library use? Counts only
# (Europe PMC search hitCount, PubMed esearch count); downloads no papers.
set -uo pipefail
q() { curl -s --max-time 90 -G "https://www.ebi.ac.uk/europepmc/webservices/rest/search" --data-urlencode "query=$1" --data-urlencode "format=json" --data-urlencode "pageSize=1" --data-urlencode "resultType=idlist" | jq -r '.hitCount // "?"'; }
pm() { curl -s --max-time 90 -G "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi" --data-urlencode "db=pubmed" --data-urlencode "term=$1" --data-urlencode "retmode=json" --data-urlencode "retmax=0" | jq -r '.esearchresult.count // "?"'; }
P='(MESH:"Child" OR MESH:"Infant" OR MESH:"Infant, Newborn" OR MESH:"Child, Preschool" OR MESH:"Adolescent")'
Y='PUB_YEAR:[2010 TO 2026]'
row() { echo "COUNT {\"what\":\"$1\",\"n\":$2}"; }
row "paediatric, all years" "$(q "$P")"
row "paediatric, 2010-2026" "$(q "$P AND $Y")"
row "paediatric, 2010-2026, with abstract" "$(q "$P AND $Y AND HAS_ABSTRACT:y")"
row "paediatric, 2010-2026, open access" "$(q "$P AND $Y AND OPEN_ACCESS:y")"
row "paediatric, 2010-2026, full text in Europe PMC" "$(q "$P AND $Y AND IN_EPMC:y")"
row "paediatric, 2010-2026, licence CC BY or CC0 (commercial use ok)" "$(q "$P AND $Y AND (LICENSE:\"cc by\" OR LICENSE:\"cc0\")")"
row "paediatric, 2010-2026, licence CC BY-NC*" "$(q "$P AND $Y AND LICENSE:\"cc by-nc\"")"
row "paediatric, 2010-2026, open access, reviews/guidelines/trials" "$(q "$P AND $Y AND OPEN_ACCESS:y AND (PUB_TYPE:\"Review\" OR PUB_TYPE:\"Systematic Review\" OR PUB_TYPE:\"Practice Guideline\" OR PUB_TYPE:\"Guideline\" OR PUB_TYPE:\"Randomized Controlled Trial\" OR PUB_TYPE:\"Meta-Analysis\")")"
row "paediatric, 2010-2026, CC BY/CC0, reviews/guidelines/trials" "$(q "$P AND $Y AND (LICENSE:\"cc by\" OR LICENSE:\"cc0\") AND (PUB_TYPE:\"Review\" OR PUB_TYPE:\"Systematic Review\" OR PUB_TYPE:\"Practice Guideline\" OR PUB_TYPE:\"Guideline\" OR PUB_TYPE:\"Randomized Controlled Trial\" OR PUB_TYPE:\"Meta-Analysis\")")"
row "paediatric, 2010-2026, CC BY/CC0, low/middle-income + Africa" "$(q "$P AND $Y AND (LICENSE:\"cc by\" OR LICENSE:\"cc0\") AND (Africa OR Sudan OR \"low-income\" OR \"low- and middle-income\" OR LMIC)")"
row "PubMed: child/infant/adolescent MeSH, 2010-2026" "$(pm '("child"[MeSH] OR "infant"[MeSH] OR "adolescent"[MeSH]) AND 2010:2026[dp]')"
row "PubMed: same, free full text" "$(pm '("child"[MeSH] OR "infant"[MeSH] OR "adolescent"[MeSH]) AND 2010:2026[dp] AND free full text[sb]')"
