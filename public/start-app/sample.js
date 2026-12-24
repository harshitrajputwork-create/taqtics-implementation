/* Made-up client "Chai Junction". Nobody here is real. */
(function (root) {
const stores = [['Chai Junction Hospitality LLP'], ['Outlet master, December'], [],
 ['Sr No', 'Outlet Name', 'Outlet Code', 'Full Address', 'Locality', 'City', 'Google Location', 'Landlord'],
 ['1', 'Chai Junction Koregaon Park', 'CJ-01', 'Shop 4, Lane 6, North Main Road', 'Koregaon Park', 'Pune', '18.5362, 73.8940', 'S. Rao'],
 ['2', 'Chai Junction Viman Nagar', 'CJ-02', 'Ground Floor, Datta Mandir Chowk', 'Viman Nagar', 'Pune', 'https://www.google.com/maps/place/x/@18.5679,73.9143,17z', 'S. Rao'],
 ['3', 'Chai Junction Baner', 'CJ-03', '12 Baner Road, near Balewadi Phata', 'Baner', 'Pune', 'HW89+56 Pune', 'M. Joshi'],
 ['4', 'Chai Junction Kharadi', 'CJ-04', '', 'Kharadi', 'Pune', '18.5515, 73.9348', 'M. Joshi'],
 ['5', 'Chai Junction Bandra', 'CJ-05', '21 Hill Road', 'Bandra West', 'Mumbai', '19.0544, 72.8402', 'K. Shah'],
 ['6', 'Chai Junction Powai', 'CJ-05', 'Unit 8, Central Avenue', 'Hiranandani', 'Mumbai', '19.1176, 72.9060', 'K. Shah'],
 ['7', 'Chai Junction Indiranagar', 'CJ-07', '100 Feet Road, HAL 2nd Stage', 'Indiranagar', 'Bengaluru', '12.9719, 77.6412', 'R. Iyer'],
 ['8', 'Chai Junction HSR Layout', 'CJ-08', '27th Main, Sector 1', 'HSR Layout', 'Bengaluru', '', 'R. Iyer']];
const H = ['Emp Code', 'Employee Name', 'Mail ID', 'Contact No', 'Job Title', 'Work Location', 'Reporting Manager', 'Date of Joining'];
const at = n => n.toLowerCase().replace(/[^a-z ]/g, '').trim().replace(/ +/g, '.') + '@chaijunction.example';
const P = [
 ['CJ100', 'Meera Kulkarni', 'Founder', 'Head Office', ''], ['CJ101', 'Arjun Menon', 'Area Manager', '', 'Meera Kulkarni'], ['CJ102', 'Farah Sheikh', 'Area Manager', '', 'Meera Kulkarni'],
 ['CJ103', 'Dev Patil', 'Maintenance Executive', 'Head Office', 'Meera Kulkarni'],
 ['CJ110', 'Rohit Shinde', 'Store Manager', 'Koregaon Park', 'Arjun Menon'], ['CJ111', 'Sneha Pawar', 'Store Mgr', 'Chai Junction Viman Nagar', 'Arjun Menon'], ['CJ112', 'Imran Khan', 'STORE MANAGER', 'Chai Junction Banner', 'Arjun Menon'], ['CJ113', 'Lakshmi Nair', 'Store Manager', 'Chai Junction Kharadi', 'Arjun Menon'],
 ['CJ114', 'Karan Mehta', 'Store Manager', 'Chai Junction Bandra', 'Farah Sheikh'], ['CJ115', 'Anita Dsouza', 'Store Manager', 'Chai Junction Powai', 'Farah Sheikh'], ['CJ116', 'Vikram Rao', 'Store Manager', 'Chai Junction Indiranagar', 'Farah Shaikh'],
 ['CJ120', 'Pooja Jadhav', 'Shift In-charge', 'Koregaon Park', 'Rohit Shinde'], ['CJ121', 'Sameer Ali', 'Shift Incharge', 'Chai Junction Viman Nagar', 'Sneha Pawar'], ['CJ122', 'Neha Gupta', 'Shift In-charge', 'Chai Junction Banner', 'Imran Khan'], ['CJ123', 'Ravi Yadav', 'Shift In-charge', 'Chai Junction Bandra', 'Karan Mehta'], ['CJ124', 'Divya Shetty', 'Shift In-charge', 'Chai Junction Indiranagar', 'Vikram Rao'],
 ['CJ130', 'Amit Kamble', 'Barista', 'Koregaon Park', 'Rohit Shinde'], ['CJ131', 'Kavita More', 'Barista', 'Chai Junction Viman Nagar', 'Sneha Pawar'], ['CJ132', 'Suresh Babu', 'Barista', 'Chai Junction Kharadi', 'Lakshmi Nair'], ['CJ133', 'Tara Singh', 'Barista', 'Chai Junction Powai', 'Anita Dsouza'], ['CJ134', 'Joseph', 'Barista', 'Chai Junction Bandra', 'Karan Mehta'], ['CJ135', 'Nikhil Reddy', 'Barista', 'Chai Junction Indiranagar', 'Vikram Rao'], ['CJ131', 'Omkar Desai', 'Barista', 'Chai Junction Banner', 'Imran Khan'], ['CJ137', 'Priya Das', 'Barista', 'Chai Junction HSR Layout', 'Ganesh Hegde']];
const hr = [H, ...P.map((p, i) => [p[0], p[1], p[0] === 'CJ133' ? '' : p[0] === 'CJ124' ? 'divya.shetty at chaijunction.example' : at(p[1]), '+91 98' + String(55500100 + i * 7), p[2], p[3], p[4], '2025-0' + (1 + i % 9) + '-10'])];
const opening = [['Store Opening Checklist'], [], ['No', 'Check Point', 'Yes / No', 'Remarks'],
 ...['Shutter and signage lights are on', 'Floor, tables and counter are clean', 'Milk and paneer are below 5°C', 'Tea boiler reaches temperature', 'Staff are in uniform with hair covered', 'Hand wash station has soap and towels', 'Billing machine and card machine work', 'Yesterday’s waste has been cleared'].map((q, i) => [String(i + 1), q, '', ''])];
const audits = [['Checklist name', 'How often', 'Start time', 'Due time', 'Outlets', 'Responsible', 'Escalate to', 'Photo required'],
 ['Store Opening Checklist', 'Every day', '8 AM', '10 AM', 'All outlets', 'Store Manager', 'Area Manager', 'Only when failed'],
 ['Kitchen Temperature Log', 'Daily at 11 AM, 3 PM, 7 PM', '', '', 'All Pune outlets', 'Shift Incharge', 'Store Manager', 'No'],
 ['Closing Checklist', 'Daily', '10 PM', '11:30 PM', 'All outlets except Powai', 'Shift Incharge', 'Store Manager', 'Yes'],
 ['Monthly Hygiene Audit', 'Monthly', '1st, 9 AM', '5th, 6 PM', 'All outlets', 'Store Manager', 'Area Manager', 'Yes']];
const note = `Hi team, sharing the rest here as I don't have it in a sheet.

Company is Chai Junction Hospitality LLP, brand name Chai Junction. Head office is 3rd Floor, Senapati Bapat Road, Pune, Maharashtra 411016. Office phone 020 5550 1234. Meera will be the admin.

Common complaints from outlets:
- AC not cooling, Dev Patil handles it, should be closed in 4 hours, high priority
- Tea boiler not heating, Dev Patil, 2 hours, this is the most urgent one
- Billing machine not printing. Store manager should fix it same day.
- Water leakage in kitchen, Dev`;
const training = [['Topic', 'Video name', 'For whom', 'Outlets', 'From date', 'To date'], ['Hygiene basics', 'Hand washing in 6 steps', 'Barista, Shift Incharge', 'All outlets', '2027-01-04', '2027-01-31'], ['Service', 'How to greet a guest', 'Barista', 'All outlets', '2027-02-10', '2027-02-01']];
const F = [{ name: 'Outlet list Dec.xlsx', step: 'stores', sheets: [['Outlets', stores]] }, { name: 'HR export.csv', step: 'users', sheets: [['Sheet1', hr]] }, { name: 'Our checklists.xlsx', step: 'processes', sheets: [['Schedule', audits], ['Opening', opening]] }, { name: 'Training plan.xlsx', step: 'training', sheets: [['Plan', training]] }, { name: 'Message from client.txt', step: 'tickets', text: note }];
if (typeof module !== 'undefined') module.exports = F; else root.SAMPLE = F;
})(this);
