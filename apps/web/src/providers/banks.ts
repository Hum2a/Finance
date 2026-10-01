export type Bank = {
  id: string;
  name: string;
  website: string;
  colour: string;
  aliases: readonly string[];
  category: 'Bank' | 'Building society' | 'Savings & investments';
};

/** Provider names and branding only. Product availability and interest rates are entered by the user. */
export const BANKS: readonly Bank[] = [
  { id: 'chase', name: 'Chase', website: 'https://www.chase.co.uk/', colour: '#117ACA', aliases: ['Chase UK', 'Chase Bank'], category: 'Bank' },
  { id: 'nationwide', name: 'Nationwide', website: 'https://www.nationwide.co.uk/', colour: '#004A8F', aliases: ['Nationwide Building Society'], category: 'Building society' },
  { id: 'monzo', name: 'Monzo', website: 'https://monzo.com/', colour: '#E95D5A', aliases: ['Monzo Bank'], category: 'Bank' },
  { id: 'starling', name: 'Starling Bank', website: 'https://www.starlingbank.com/', colour: '#6935D3', aliases: ['Starling'], category: 'Bank' },
  { id: 'barclays', name: 'Barclays', website: 'https://www.barclays.co.uk/', colour: '#00AEEF', aliases: ['Barclays Bank'], category: 'Bank' },
  { id: 'hsbc', name: 'HSBC', website: 'https://www.hsbc.co.uk/', colour: '#DB0011', aliases: ['HSBC UK'], category: 'Bank' },
  { id: 'lloyds', name: 'Lloyds Bank', website: 'https://www.lloydsbank.com/', colour: '#006A4D', aliases: ['Lloyds'], category: 'Bank' },
  { id: 'natwest', name: 'NatWest', website: 'https://www.natwest.com/', colour: '#5A287D', aliases: ['NatWest Bank', 'National Westminster Bank'], category: 'Bank' },
  { id: 'santander', name: 'Santander', website: 'https://www.santander.co.uk/', colour: '#EC0000', aliases: ['Santander UK'], category: 'Bank' },
  { id: 'halifax', name: 'Halifax', website: 'https://www.halifax.co.uk/', colour: '#005EB8', aliases: [], category: 'Bank' },
  { id: 'first-direct', name: 'first direct', website: 'https://www.firstdirect.com/', colour: '#242424', aliases: ['First Direct Bank'], category: 'Bank' },
  { id: 'tsb', name: 'TSB', website: 'https://www.tsb.co.uk/', colour: '#007BC4', aliases: ['TSB Bank'], category: 'Bank' },
  { id: 'rbs', name: 'Royal Bank of Scotland', website: 'https://www.rbs.co.uk/', colour: '#1D3A67', aliases: ['RBS'], category: 'Bank' },
  { id: 'virgin-money', name: 'Virgin Money', website: 'https://uk.virginmoney.com/', colour: '#CC0000', aliases: [], category: 'Bank' },
  { id: 'zopa', name: 'Zopa', website: 'https://www.zopa.com/', colour: '#007A6B', aliases: ['Zopa Bank'], category: 'Bank' },
  { id: 'atom', name: 'Atom Bank', website: 'https://www.atombank.co.uk/', colour: '#E91F76', aliases: ['Atom'], category: 'Bank' },
  { id: 'tandem', name: 'Tandem', website: 'https://www.tandem.co.uk/', colour: '#005747', aliases: ['Tandem Bank'], category: 'Bank' },
  { id: 'marcus', name: 'Marcus', website: 'https://www.marcus.co.uk/', colour: '#4279A3', aliases: ['Marcus by Goldman Sachs', 'Goldman Sachs'], category: 'Bank' },
  { id: 'paragon', name: 'Paragon', website: 'https://www.paragonbank.co.uk/', colour: '#A1007D', aliases: ['Paragon Bank'], category: 'Bank' },
  { id: 'shawbrook', name: 'Shawbrook', website: 'https://www.shawbrook.co.uk/', colour: '#004D43', aliases: ['Shawbrook Bank'], category: 'Bank' },
  { id: 'aldermore', name: 'Aldermore', website: 'https://www.aldermore.co.uk/', colour: '#E86826', aliases: ['Aldermore Bank'], category: 'Bank' },
  { id: 'oaknorth', name: 'OakNorth', website: 'https://oaknorth.co.uk/', colour: '#003D36', aliases: ['OakNorth Bank'], category: 'Bank' },
  { id: 'coventry', name: 'Coventry Building Society', website: 'https://www.coventrybuildingsociety.co.uk/', colour: '#00856A', aliases: ['Coventry'], category: 'Building society' },
  { id: 'yorkshire', name: 'Yorkshire Building Society', website: 'https://www.ybs.co.uk/', colour: '#006643', aliases: ['YBS'], category: 'Building society' },
  { id: 'skipton', name: 'Skipton Building Society', website: 'https://www.skipton.co.uk/', colour: '#0073AE', aliases: ['Skipton'], category: 'Building society' },
  { id: 'leeds', name: 'Leeds Building Society', website: 'https://www.leedsbuildingsociety.co.uk/', colour: '#00529B', aliases: [], category: 'Building society' },
  { id: 'nsandi', name: 'NS&I', website: 'https://www.nsandi.com/', colour: '#007D32', aliases: ['NS and I', 'National Savings and Investments', 'National Savings & Investments'], category: 'Savings & investments' },
  { id: 'trading-212', name: 'Trading 212', website: 'https://www.trading212.com/', colour: '#008CCB', aliases: ['Trading212', 'T212'], category: 'Savings & investments' },
  { id: 'chip', name: 'Chip', website: 'https://www.getchip.uk/', colour: '#EF5179', aliases: [], category: 'Savings & investments' },
  { id: 'moneybox', name: 'Moneybox', website: 'https://www.moneyboxapp.com/', colour: '#00857D', aliases: [], category: 'Savings & investments' },
  { id: 'plum', name: 'Plum', website: 'https://withplum.com/', colour: '#724DE8', aliases: [], category: 'Savings & investments' },
] as const;
