import type { ExternalMockLinkItem } from '../types/raavankingx';

export interface VerifiedFreeSeriesEntry {
  id: string;
  title: string;
  category: string;
  description: string;
  url: string;
  badgeText: string;
}

export const VERIFIED_FREE_SERIES_PACK_1: VerifiedFreeSeriesEntry[] = [
  {
    id: 'ext_ssc_cgl',
    title: 'SSC CGL Full Mock Series',
    category: 'SSC',
    description: 'Tier I & Tier II previous year papers and free full mock tests.',
    url: 'https://repeatermock.com/tb/test-series/ssc-cgl',
    badgeText: 'FREE MOCK',
  },
  {
    id: 'ext_rrb_ntpc_pyq',
    title: 'RRB NTPC Previous Year Series',
    category: 'Railway',
    description: 'CBT 1 & CBT 2 Railway NTPC previous year mock papers.',
    url: 'https://repeatermock.com/tb/test-series/rrb-ntpc-previous',
    badgeText: 'FREE PYQ',
  },
  {
    id: 'ext_rrb_ntpc_ug',
    title: 'RRB NTPC UG Previous Year',
    category: 'Railway',
    description: 'Undergraduate level Railway NTPC previous year test series.',
    url: 'https://repeatermock.com/tb/test-series/rrb-ntpc-ug-previous',
    badgeText: 'FREE PYQ',
  },
  {
    id: 'ext_rrb_group_d',
    title: 'RRB Group D Previous Year',
    category: 'Railway',
    description: 'Railway Group D shift-wise previous year mock series.',
    url: 'https://repeatermock.com/tb/test-series/rrb-group-d-previous',
    badgeText: 'FREE PYQ',
  },
  {
    id: 'ext_rrb_alp',
    title: 'RRB ALP Mock Test Series',
    category: 'Railway',
    description: 'Assistant Loco Pilot CBT practice mock series.',
    url: 'https://repeatermock.com/tb/test-series/rrb-alp',
    badgeText: 'FREE MOCK',
  },
  {
    id: 'ext_rrb_alp_pyq',
    title: 'RRB ALP Previous Year Series',
    category: 'Railway',
    description: 'Assistant Loco Pilot previous year solved mock sets.',
    url: 'https://repeatermock.com/tb/test-series/rrb-alp-previous',
    badgeText: 'FREE PYQ',
  },
  {
    id: 'ext_rrb_je',
    title: 'RRB JE Previous Year Series',
    category: 'Railway',
    description: 'Junior Engineer previous year Railway CBT mock tests.',
    url: 'https://repeatermock.com/tb/test-series/rrb-je-previous',
    badgeText: 'FREE PYQ',
  },
  {
    id: 'ext_rrb_technician',
    title: 'RRB Technician Previous Year',
    category: 'Railway',
    description: 'Railway Technician Grade previous year mock papers.',
    url: 'https://repeatermock.com/tb/test-series/rrb-technician-previous',
    badgeText: 'FREE PYQ',
  },
  {
    id: 'ext_rpf_constable',
    title: 'RPF Constable Mock Series',
    category: 'Railway',
    description: 'Railway Protection Force Constable practice test series.',
    url: 'https://repeatermock.com/tb/test-series/rpf-constable',
    badgeText: 'FREE MOCK',
  },
  {
    id: 'ext_rrb_section_ctrl',
    title: 'RRB Section Controller Series',
    category: 'Railway',
    description: 'Railway Section Controller free practice mock series.',
    url: 'https://repeatermock.com/tb/test-series/rrb-section-controller',
    badgeText: 'FREE MOCK',
  },
  {
    id: 'ext_ibps_clerk',
    title: 'IBPS Clerk Previous Year',
    category: 'Banking',
    description: 'IBPS Clerk Prelims & Mains previous year mock tests.',
    url: 'https://repeatermock.com/tb/test-series/ibps-clerk-previous',
    badgeText: 'FREE PYQ',
  },
  {
    id: 'ext_ibps_rrb_po',
    title: 'IBPS RRB PO Previous Year',
    category: 'Banking',
    description: 'Regional Rural Bank PO previous year mock test series.',
    url: 'https://repeatermock.com/tb/test-series/ibps-rrb-po-previous',
    badgeText: 'FREE PYQ',
  },
  {
    id: 'ext_cds_pyq',
    title: 'CDS Previous Year Series',
    category: 'Defence',
    description: 'Combined Defence Services previous year question papers.',
    url: 'https://repeatermock.com/tb/test-series/cds-previous',
    badgeText: 'FREE PYQ',
  },
  {
    id: 'ext_general_science',
    title: 'General Science Practice Series',
    category: 'GK & Science',
    description: 'Physics, Chemistry & Biology practice sets for SSC & Railway.',
    url: 'https://repeatermock.com/tb/test-series/general-science',
    badgeText: 'FREE MOCK',
  },
];

export const VERIFIED_FREE_SERIES_PACK_2: VerifiedFreeSeriesEntry[] = [
  // SSC
  { id: 'ctm_ssc', title: 'SSC All Exams Hub', category: 'SSC', description: 'Combined free mock test hub for all SSC exams.', url: 'https://crackthemock.in/mock-test/ssc', badgeText: 'FREE MOCK' },
  { id: 'ctm_ssc_cgl', title: 'SSC CGL Mock Tests', category: 'SSC', description: 'SSC CGL Tier I & II free practice mock tests.', url: 'https://crackthemock.in/mock-test/ssc-cgl', badgeText: 'FREE MOCK' },
  { id: 'ctm_ssc_chsl', title: 'SSC CHSL Mock Tests', category: 'SSC', description: 'SSC CHSL free online practice mock test series.', url: 'https://crackthemock.in/mock-test/ssc-chsl', badgeText: 'FREE MOCK' },
  { id: 'ctm_ssc_cpo', title: 'SSC CPO Mock Tests', category: 'SSC', description: 'SSC CPO Sub-Inspector free CBT mock tests.', url: 'https://crackthemock.in/mock-test/ssc-cpo', badgeText: 'FREE MOCK' },
  { id: 'ctm_ssc_gd', title: 'SSC GD Constable Mocks', category: 'SSC', description: 'SSC GD Constable free practice mock tests.', url: 'https://crackthemock.in/mock-test/ssc-gd', badgeText: 'FREE MOCK' },
  { id: 'ctm_ssc_je', title: 'SSC JE Mock Tests', category: 'SSC', description: 'SSC Junior Engineer free CBT practice mocks.', url: 'https://crackthemock.in/mock-test/ssc-je', badgeText: 'FREE MOCK' },
  { id: 'ctm_ssc_jht', title: 'SSC JHT Mock Tests', category: 'SSC', description: 'SSC Junior Hindi Translator free practice series.', url: 'https://crackthemock.in/mock-test/ssc-jht', badgeText: 'FREE MOCK' },
  { id: 'ctm_ssc_mts', title: 'SSC MTS Mock Tests', category: 'SSC', description: 'SSC Multi-Tasking Staff free online mock tests.', url: 'https://crackthemock.in/mock-test/ssc-mts', badgeText: 'FREE MOCK' },
  { id: 'ctm_ssc_sel_post', title: 'SSC Selection Post Mocks', category: 'SSC', description: 'SSC Selection Post Phase free mock test series.', url: 'https://crackthemock.in/mock-test/ssc-selection-post', badgeText: 'FREE MOCK' },
  { id: 'ctm_ssc_steno', title: 'SSC Stenographer Mocks', category: 'SSC', description: 'SSC Stenographer Grade C & D free mock tests.', url: 'https://crackthemock.in/mock-test/ssc-stenographer', badgeText: 'FREE MOCK' },
  // Railway
  { id: 'ctm_rrb', title: 'RRB Railway Exams Hub', category: 'Railway', description: 'Combined free mock test hub for all Railway exams.', url: 'https://crackthemock.in/mock-test/rrb', badgeText: 'FREE MOCK' },
  { id: 'ctm_rrb_ntpc', title: 'RRB NTPC Mock Tests', category: 'Railway', description: 'Railway NTPC CBT 1 & 2 free mock tests.', url: 'https://crackthemock.in/mock-test/rrb-ntpc', badgeText: 'FREE MOCK' },
  { id: 'ctm_rrb_ntpc_ug', title: 'RRB NTPC UG Mock Tests', category: 'Railway', description: 'Railway NTPC Undergraduate free practice mocks.', url: 'https://crackthemock.in/mock-test/rrb-ntpc-ug', badgeText: 'FREE MOCK' },
  { id: 'ctm_rrb_group_d', title: 'RRB Group D Mock Tests', category: 'Railway', description: 'Railway Group D free online practice mock tests.', url: 'https://crackthemock.in/mock-test/rrb-group-d', badgeText: 'FREE MOCK' },
  { id: 'ctm_rrb_alp', title: 'RRB ALP Mock Tests', category: 'Railway', description: 'Assistant Loco Pilot free CBT mock series.', url: 'https://crackthemock.in/mock-test/rrb-alp', badgeText: 'FREE MOCK' },
  { id: 'ctm_rrb_je', title: 'RRB JE Mock Tests', category: 'Railway', description: 'Railway Junior Engineer free mock test series.', url: 'https://crackthemock.in/mock-test/rrb-je', badgeText: 'FREE MOCK' },
  { id: 'ctm_rrb_tech', title: 'RRB Technician Mocks', category: 'Railway', description: 'Railway Technician free online mock tests.', url: 'https://crackthemock.in/mock-test/rrb-technician', badgeText: 'FREE MOCK' },
  { id: 'ctm_rrb_min', title: 'RRB Ministerial Mocks', category: 'Railway', description: 'Railway Ministerial & Isolated Categories mocks.', url: 'https://crackthemock.in/mock-test/rrb-ministerial', badgeText: 'FREE MOCK' },
  { id: 'ctm_rrb_para', title: 'RRB Paramedical Mocks', category: 'Railway', description: 'Railway Paramedical free practice mock tests.', url: 'https://crackthemock.in/mock-test/rrb-paramedical', badgeText: 'FREE MOCK' },
  { id: 'ctm_rpf_const', title: 'RPF Constable Mocks', category: 'Railway', description: 'RPF Constable free online practice mock tests.', url: 'https://crackthemock.in/mock-test/rpf-constable', badgeText: 'FREE MOCK' },
  { id: 'ctm_rpf_si', title: 'RPF SI Mock Tests', category: 'Railway', description: 'RPF Sub-Inspector free CBT mock tests.', url: 'https://crackthemock.in/mock-test/rpf-si', badgeText: 'FREE MOCK' },
  // Banking & Insurance
  { id: 'ctm_banking', title: 'Banking Exams Mock Hub', category: 'Banking', description: 'IBPS, SBI & RRB Banking free mock test series.', url: 'https://crackthemock.in/mock-test/banking', badgeText: 'FREE MOCK' },
  { id: 'ctm_insurance', title: 'Insurance Exams Mocks', category: 'Banking', description: 'LIC, NIACL & Insurance exams free mock tests.', url: 'https://crackthemock.in/mock-test/insurance', badgeText: 'FREE MOCK' },
  // Police & Defence
  { id: 'ctm_defence', title: 'Defence Exams Mock Hub', category: 'Defence', description: 'Combined Defence & Armed Forces free mock tests.', url: 'https://crackthemock.in/mock-test/defence', badgeText: 'FREE MOCK' },
  { id: 'ctm_afcat', title: 'AFCAT Mock Tests', category: 'Defence', description: 'Air Force Common Admission Test free mock series.', url: 'https://crackthemock.in/mock-test/afcat', badgeText: 'FREE MOCK' },
  { id: 'ctm_agniveer', title: 'Agniveer Vayu Mocks', category: 'Defence', description: 'IAF Agniveer Vayu free online practice mocks.', url: 'https://crackthemock.in/mock-test/agniveer-vayu', badgeText: 'FREE MOCK' },
  { id: 'ctm_capf_ib', title: 'CAPF & IB Exams Hub', category: 'Defence', description: 'CAPF & Intelligence Bureau free mock test hub.', url: 'https://crackthemock.in/mock-test/capf-ib', badgeText: 'FREE MOCK' },
  { id: 'ctm_ib_acio', title: 'IB ACIO Mock Tests', category: 'Defence', description: 'IB ACIO Grade II free online practice mocks.', url: 'https://crackthemock.in/mock-test/ib-acio', badgeText: 'FREE MOCK' },
  { id: 'ctm_ib_sa', title: 'IB Security Assistant Mocks', category: 'Defence', description: 'IB Security Assistant free mock test series.', url: 'https://crackthemock.in/mock-test/ib-security-assistant', badgeText: 'FREE MOCK' },
  { id: 'ctm_state_police', title: 'State Police Exams Hub', category: 'Police', description: 'All State Police free online mock tests.', url: 'https://crackthemock.in/mock-test/state-police', badgeText: 'FREE MOCK' },
  { id: 'ctm_dp_const', title: 'Delhi Police Constable', category: 'Police', description: 'Delhi Police Constable free practice mock tests.', url: 'https://crackthemock.in/mock-test/delhi-police-constable', badgeText: 'FREE MOCK' },
  { id: 'ctm_dp_hc', title: 'Delhi Police Head Constable', category: 'Police', description: 'Delhi Police HC Ministerial free mock tests.', url: 'https://crackthemock.in/mock-test/delhi-police-head-constable', badgeText: 'FREE MOCK' },
  { id: 'ctm_dp_awo', title: 'Delhi Police AWO/TPO', category: 'Police', description: 'Delhi Police AWO/TPO free CBT mock series.', url: 'https://crackthemock.in/mock-test/delhi-police-awo-tpo', badgeText: 'FREE MOCK' },
  { id: 'ctm_dp_driver', title: 'Delhi Police Driver Mocks', category: 'Police', description: 'Delhi Police Driver free online practice mocks.', url: 'https://crackthemock.in/mock-test/delhi-police-driver', badgeText: 'FREE MOCK' },
  { id: 'ctm_up_si', title: 'UP Police SI Mock Tests', category: 'Police', description: 'UP Police Sub-Inspector free online mock tests.', url: 'https://crackthemock.in/mock-test/up-police-si', badgeText: 'FREE MOCK' },
  { id: 'ctm_mp_police', title: 'MP Police Constable Mocks', category: 'Police', description: 'MP Police Constable free practice mock series.', url: 'https://crackthemock.in/mock-test/mp-police-constable', badgeText: 'FREE MOCK' },
  { id: 'ctm_hp_police', title: 'HP Police Constable Mocks', category: 'Police', description: 'Himachal Pradesh Police Constable free mocks.', url: 'https://crackthemock.in/mock-test/hp-police-constable', badgeText: 'FREE MOCK' },
  { id: 'ctm_forest_jail', title: 'Forest & Jail Exams Hub', category: 'Police', description: 'Forest Guard & Jail Warder free mock tests.', url: 'https://crackthemock.in/mock-test/forest-jail', badgeText: 'FREE MOCK' },
  { id: 'ctm_mp_forest', title: 'MP Forest Guard Mocks', category: 'Police', description: 'MP Forest Guard free online practice mocks.', url: 'https://crackthemock.in/mock-test/mp-forest-guard', badgeText: 'FREE MOCK' },
  // UPSC & State PCS / Govt Jobs
  { id: 'ctm_upsc', title: 'UPSC Exams Mock Hub', category: 'UPSC', description: 'UPSC free practice mock tests and series.', url: 'https://crackthemock.in/mock-test/upsc', badgeText: 'FREE MOCK' },
  { id: 'ctm_upsc_capf', title: 'UPSC CAPF AC Mocks', category: 'UPSC', description: 'UPSC CAPF Assistant Commandant free mocks.', url: 'https://crackthemock.in/mock-test/upsc-capf-ac', badgeText: 'FREE MOCK' },
  { id: 'ctm_upsc_epfo', title: 'UPSC EPFO Mock Tests', category: 'UPSC', description: 'UPSC EPFO free online practice mock series.', url: 'https://crackthemock.in/mock-test/upsc-epfo', badgeText: 'FREE MOCK' },
  { id: 'ctm_central_jobs', title: 'Central Govt Jobs Hub', category: 'Govt Jobs', description: 'Central government recruitment free mock hub.', url: 'https://crackthemock.in/mock-test/central-jobs', badgeText: 'FREE MOCK' },
  { id: 'ctm_state_jobs', title: 'State Govt Jobs Hub', category: 'State Exams', description: 'State-level recruitment free mock test hub.', url: 'https://crackthemock.in/mock-test/state-jobs', badgeText: 'FREE MOCK' },
  { id: 'ctm_state_pcs', title: 'State PCS Exams Hub', category: 'State Exams', description: 'Combined State PCS free mock test series.', url: 'https://crackthemock.in/mock-test/state-pcs', badgeText: 'FREE MOCK' },
  { id: 'ctm_uppsc_pcs', title: 'UPPSC PCS Mock Tests', category: 'State Exams', description: 'UPPSC PCS Prelims free online mock tests.', url: 'https://crackthemock.in/mock-test/uppsc-pcs', badgeText: 'FREE MOCK' },
  { id: 'ctm_upsssc_pet', title: 'UPSSSC PET Mock Tests', category: 'State Exams', description: 'UPSSSC PET free practice mock test series.', url: 'https://crackthemock.in/mock-test/upsssc-pet', badgeText: 'FREE MOCK' },
  { id: 'ctm_bpsc_cce', title: 'BPSC CCE Mock Tests', category: 'State Exams', description: 'Bihar PSC CCE free online practice mocks.', url: 'https://crackthemock.in/mock-test/bpsc-cce', badgeText: 'FREE MOCK' },
  { id: 'ctm_mppsc', title: 'MPPSC State Service Mocks', category: 'State Exams', description: 'MPPSC State Service free practice mock series.', url: 'https://crackthemock.in/mock-test/mppsc-state-service', badgeText: 'FREE MOCK' },
  { id: 'ctm_mp_patwari', title: 'MP Patwari Mock Tests', category: 'State Exams', description: 'MP Patwari free online practice mock tests.', url: 'https://crackthemock.in/mock-test/mp-patwari', badgeText: 'FREE MOCK' },
  { id: 'ctm_cgpsc', title: 'CGPSC State Service Mocks', category: 'State Exams', description: 'Chhattisgarh PSC free online mock tests.', url: 'https://crackthemock.in/mock-test/cgpsc-state-service', badgeText: 'FREE MOCK' },
  { id: 'ctm_opsc_ocs', title: 'OPSC OCS Mock Tests', category: 'State Exams', description: 'Odisha PSC OCS free practice mock tests.', url: 'https://crackthemock.in/mock-test/opsc-ocs', badgeText: 'FREE MOCK' },
  { id: 'ctm_ossc_cgl', title: 'OSSC CGL Mock Tests', category: 'State Exams', description: 'Odisha SSC CGL free online mock test series.', url: 'https://crackthemock.in/mock-test/ossc-cgl', badgeText: 'FREE MOCK' },
  { id: 'ctm_dsssb_gen', title: 'DSSSB General Paper', category: 'State Exams', description: 'DSSSB General Paper free online mock tests.', url: 'https://crackthemock.in/mock-test/dsssb-general-paper', badgeText: 'FREE MOCK' },
  // Teaching & Nursing
  { id: 'ctm_teaching', title: 'Teaching Exams Mock Hub', category: 'Teaching', description: 'All Teaching exams free practice mock test hub.', url: 'https://crackthemock.in/mock-test/teaching', badgeText: 'FREE MOCK' },
  { id: 'ctm_ctet', title: 'CTET Mock Tests', category: 'Teaching', description: 'CTET Paper I & II free online mock series.', url: 'https://crackthemock.in/mock-test/ctet', badgeText: 'FREE MOCK' },
  { id: 'ctm_kvs_prt', title: 'KVS PRT Mock Tests', category: 'Teaching', description: 'KVS Primary Teacher free practice mock tests.', url: 'https://crackthemock.in/mock-test/kvs-prt', badgeText: 'FREE MOCK' },
  { id: 'ctm_mptet', title: 'MPTET Mock Tests', category: 'Teaching', description: 'MP TET free online practice mock test series.', url: 'https://crackthemock.in/mock-test/mptet', badgeText: 'FREE MOCK' },
  { id: 'ctm_nursing', title: 'Nursing Exams Mock Hub', category: 'Medical & Nursing', description: 'Nursing officer exams free mock test hub.', url: 'https://crackthemock.in/mock-test/nursing', badgeText: 'FREE MOCK' },
  { id: 'ctm_dsssb_nurse', title: 'DSSSB Nursing Officer', category: 'Medical & Nursing', description: 'DSSSB Nursing Officer free CBT mock tests.', url: 'https://crackthemock.in/mock-test/dsssb-nursing-officer', badgeText: 'FREE MOCK' },
  // Engineering, Entrance, Law & School
  { id: 'ctm_je_psu', title: 'JE & PSU Exams Hub', category: 'Engineering', description: 'Junior Engineer & PSU free practice mock hub.', url: 'https://crackthemock.in/mock-test/je-psu', badgeText: 'FREE MOCK' },
  { id: 'ctm_uppcl_je', title: 'UPPCL JE Mock Tests', category: 'Engineering', description: 'UPPCL Junior Engineer free CBT mock tests.', url: 'https://crackthemock.in/mock-test/uppcl-je', badgeText: 'FREE MOCK' },
  { id: 'ctm_gate', title: 'GATE Mock Tests', category: 'Engineering', description: 'GATE free online practice mock test series.', url: 'https://crackthemock.in/mock-test/gate', badgeText: 'FREE MOCK' },
  { id: 'ctm_polytechnic', title: 'Polytechnic Mock Tests', category: 'Engineering', description: 'Polytechnic entrance free online mock tests.', url: 'https://crackthemock.in/mock-test/polytechnic', badgeText: 'FREE MOCK' },
  { id: 'ctm_jee', title: 'JEE Mock Tests', category: 'Entrance', description: 'JEE Main free online practice mock tests.', url: 'https://crackthemock.in/mock-test/jee', badgeText: 'FREE MOCK' },
  { id: 'ctm_neet', title: 'NEET Mock Tests', category: 'Entrance', description: 'NEET UG free online practice mock series.', url: 'https://crackthemock.in/mock-test/neet', badgeText: 'FREE MOCK' },
  { id: 'ctm_cuet', title: 'CUET Mock Tests', category: 'Entrance', description: 'CUET UG free online practice mock tests.', url: 'https://crackthemock.in/mock-test/cuet', badgeText: 'FREE MOCK' },
  { id: 'ctm_mba', title: 'MBA Entrance Mocks', category: 'Entrance', description: 'CAT & MBA entrance free mock test series.', url: 'https://crackthemock.in/mock-test/mba', badgeText: 'FREE MOCK' },
  { id: 'ctm_design', title: 'Design Entrance Mocks', category: 'Entrance', description: 'NIFT, NID & UCEED free practice mock tests.', url: 'https://crackthemock.in/mock-test/design', badgeText: 'FREE MOCK' },
  { id: 'ctm_school', title: 'School Exams Mock Hub', category: 'School', description: 'School-level free practice mock test series.', url: 'https://crackthemock.in/mock-test/school', badgeText: 'FREE MOCK' },
  { id: 'ctm_law', title: 'Law Exams Mock Hub', category: 'Law', description: 'All Law entrance & judicial free mock hub.', url: 'https://crackthemock.in/mock-test/law', badgeText: 'FREE MOCK' },
  { id: 'ctm_aibe', title: 'AIBE Mock Tests', category: 'Law', description: 'All India Bar Examination free mock series.', url: 'https://crackthemock.in/mock-test/aibe', badgeText: 'FREE MOCK' },
  { id: 'ctm_ailet', title: 'AILET Mock Tests', category: 'Law', description: 'AILET Law entrance free online mock tests.', url: 'https://crackthemock.in/mock-test/ailet', badgeText: 'FREE MOCK' },
  { id: 'ctm_clat_ug', title: 'CLAT UG Mock Tests', category: 'Law', description: 'CLAT UG free online practice mock series.', url: 'https://crackthemock.in/mock-test/clat-ug', badgeText: 'FREE MOCK' },
  { id: 'ctm_clat_pg', title: 'CLAT PG Mock Tests', category: 'Law', description: 'CLAT PG free online practice mock tests.', url: 'https://crackthemock.in/mock-test/clat-pg', badgeText: 'FREE MOCK' },
  { id: 'ctm_judiciary', title: 'Judiciary Exams Mocks', category: 'Law', description: 'State Judiciary free online practice mocks.', url: 'https://crackthemock.in/mock-test/judiciary', badgeText: 'FREE MOCK' },
];

export function buildDefaultVerifiedFreeLinks(): ExternalMockLinkItem[] {
  return [...VERIFIED_FREE_SERIES_PACK_1, ...VERIFIED_FREE_SERIES_PACK_2].map((item, idx) => ({
    ...item,
    logoUrl: '',
    thumbnailUrl: '',
    layoutOrder: idx,
    enabled: false,
  }));
}

export function mergeExternalLinksWithCatalog(
  firestoreLinks: ExternalMockLinkItem[],
  serverLinks: ExternalMockLinkItem[]
): ExternalMockLinkItem[] {
  if (firestoreLinks.length === 0) {
    return [...serverLinks].sort((a, b) => a.layoutOrder - b.layoutOrder).slice(0, 100);
  }
  // Once the admin saves any Pack 2 link (ctm_*), trust Firestore strictly so edits/deletions stick.
  const hasPack2Saved = firestoreLinks.some((l) => l.id.startsWith('ctm_'));
  if (hasPack2Saved) {
    return [...firestoreLinks].sort((a, b) => a.layoutOrder - b.layoutOrder).slice(0, 100);
  }
  const seenUrls = new Set(firestoreLinks.map((l) => l.url.trim().toLowerCase()));
  const seenIds = new Set(firestoreLinks.map((l) => l.id));
  const merged = [...firestoreLinks].sort((a, b) => a.layoutOrder - b.layoutOrder);
  for (const s of serverLinks) {
    if (merged.length >= 100) break;
    if (seenIds.has(s.id) || seenUrls.has(s.url.trim().toLowerCase())) continue;
    merged.push({ ...s, layoutOrder: merged.length });
    seenIds.add(s.id);
    seenUrls.add(s.url.trim().toLowerCase());
  }
  return merged;
}
