// The seven-world map, server-side copy of the clients' groupings. `scripts/check_world_map.py`
// parses this table with the web, Android and iOS rules, so a course that changes world has to
// change in every client at once.
export const WORLDS=[
  {name:'The Wordsmith Citadel',subtitle:'English',codes:['EL001','EL002','EL003','EL004']},
  {name:'The Number Forge',subtitle:'Mathematics',codes:['MT001','MT002','MT003','MT004']},
  {name:'The Discovery Wilds',subtitle:'Science',codes:['SN001','SN002','SN003','SN006']},
  {name:'The History Archives',subtitle:'Social Science',codes:['SS005','SS004','SS006','SS001','SS003']},
  {name:'The Skill Trials',subtitle:'Required electives',codes:['HS002','CT001','FTXXX','FTXXX-19','FTXXX-20']},
  {name:'The Horizon Isles',subtitle:'General Education',codes:['EL008','HU001','AH001','PS001','SP001','CO001']},
  {name:'The Wildcard Realm',subtitle:'Additional electives',codes:['ELEC']}
];
// Mirrors the clients' match rule: a course belongs to the first world listing its id or its code.
export function worldIndexFor(course){
  if(!course)return -1;
  return WORLDS.findIndex(w=>w.codes.includes(course.id)||w.codes.includes(course.code));
}
// Worlds 1-5 unseal at i*3 verified credits; worlds 0 and 6 are always open.
export const WORLD_CREDIT_GATE=[0,3,6,9,12,15,18];
export function worldSealedFor(course,credits){
  const i=worldIndexFor(course);
  return i>0&&i<6&&credits<(WORLD_CREDIT_GATE[i]||0);
}
export function worldSealMessage(course,credits){
  const i=worldIndexFor(course);
  return `${WORLDS[i]?.name||'That world'} is sealed until ${WORLD_CREDIT_GATE[i]||0} verified credits (you have ${credits})`;
}
