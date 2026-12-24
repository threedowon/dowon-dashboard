// Estimated heights in mm, in the same order as the member selector.
// Reference profile https://kpopora.com/stray-kids-members-height/
// Approximate crown to eye offset, rounded from Korean anthropometry (Kim et al., Table 5).
const estimatedStatureMM=[1710, 1720, 1670, 1790, 1690, 1710, 1780, 1720];
const crownToEyeMM=115;
// Fixed coordinates in the 800 x 1120 calibration space. Each entry stores
// the median eye centre in near-frontal views and the relative mm per pixel.
const clips={
 "1-1": [
  415.95,
  325.25,
  1.101451
 ],
 "1-2": [
  383.58,
  320.93,
  1.14506
 ],
 "1-3": [
  350.9,
  340.36,
  1.163507
 ],
 "2-1": [
  367.84,
  301.57,
  1.079295
 ],
 "2-2": [
  370.48,
  302.71,
  1.084677
 ],
 "3-1": [
  425.38,
  344.67,
  1.08622
 ],
 "3-2": [
  440.95,
  343.43,
  1.079338
 ],
 "4-1": [
  355.49,
  291.03,
  1.13083
 ],
 "4-2": [
  362.46,
  285.61,
  1.137176
 ],
 "5-1": [
  372.33,
  324.23,
  1.099654
 ],
 "5-2": [
  395.55,
  319.59,
  1.085614
 ],
 "6-1": [
  344.97,
  315.03,
  1.157964
 ],
 "6-2": [
  354.66,
  309.95,
  1.128694
 ],
 "7-1": [
  386.13,
  272.49,
  1.115788
 ],
 "7-2": [
  378.05,
  275.27,
  1.137026
 ],
 "8-1": [
  375.72,
  290.37,
  1.085067
 ],
 "8-2": [
  379.74,
  305.83,
  1.081635
 ]
};
for(const [id,clip] of Object.entries(clips)){
 clip.push(estimatedStatureMM[Number(id[0])-1]-crownToEyeMM);
}
