// Who plays in each of the 12 match scripts. All teams and players are fictional.
//
// A script always has the same fixture, so its commentary and summaries repeat
// and come from the cache. Never change a squad or a fixture while a match that
// uses it is being played: its first ball stored a copy of both teams.

// Players are in batting order: openers first, the keeper third, and players 6
// to 11 bowl. Every surname is used once, because Ask accepts surnames alone.
const COMETS = {
  name: 'Kolkata Comets',
  players: ['A. Rao', 'V. Nair', 'K. Menon', 'D. Ghosh', 'R. Bedi', 'J. Thomas',
    'M. Sheikh', 'S. Lahiri', 'P. Kulkarni', 'T. Gill', 'N. Barua'],
};
const MARINERS = {
  name: 'Mumbai Mariners',
  players: ['H. Desai', 'I. Fernandes', 'R. Das', 'Y. Chauhan', 'B. Naidu', 'O. Mathew',
    'S. Pillai', 'C. Sawant', 'F. Ansari', 'L. Dogra', 'G. Hegde'],
};
const JACKALS = {
  name: 'Jaipur Jackals',
  players: ['V. Ranawat', 'K. Shekhawat', 'M. Khandelwal', 'D. Godara', 'H. Gehlot', 'P. Purohit',
    'T. Tanwar', 'G. Vyas', 'B. Bairwa', 'L. Khichi', 'C. Solanki'],
};
const CYCLONES = {
  name: 'Chennai Cyclones',
  players: ['S. Raghavan', 'V. Iyengar', 'N. Kandasamy', 'A. Natesan', 'R. Murugan', 'K. Elango',
    'P. Thangavel', 'J. Varghese', 'M. Palani', 'T. Ramanujam', 'D. Chettiar'],
};
const LYNX = {
  name: 'Lucknow Lynx',
  players: ['K. Srivastava', 'F. Rizvi', 'N. Awasthi', 'V. Bajpai', 'Z. Kidwai', 'H. Nigam',
    'D. Chaturvedi', 'J. Usmani', 'L. Dwivedi', 'G. Tripathi', 'I. Nizami'],
};
const GHARIALS = {
  name: 'Guwahati Gharials',
  players: ['P. Borah', 'N. Saikia', 'T. Hazarika', 'B. Gogoi', 'M. Kalita', 'J. Bordoloi',
    'H. Deka', 'K. Phukan', 'S. Baishya', 'L. Doley', 'D. Basumatary'],
};

export const TEAMS = [COMETS, MARINERS, JACKALS, CYCLONES, LYNX, GHARIALS];

// One fixture for each script, the team that bats first on the left. Every team
// plays 4 matches and bats first in 2, and no team plays twice in a row.
const FIXTURES = [
  [COMETS, MARINERS],
  [JACKALS, CYCLONES],
  [GHARIALS, LYNX],
  [CYCLONES, COMETS],
  [GHARIALS, MARINERS],
  [LYNX, JACKALS],
  [MARINERS, CYCLONES],
  [LYNX, COMETS],
  [MARINERS, JACKALS],
  [COMETS, GHARIALS],
  [CYCLONES, LYNX],
  [JACKALS, GHARIALS],
];

export const teamsOfScript = (scriptId) => FIXTURES[scriptId - 1];
