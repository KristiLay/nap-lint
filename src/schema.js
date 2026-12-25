// Finds LocalBusiness data inside JSON-LD.

// LocalBusiness and its subtypes on schema.org.
const TYPES = new Set(`LocalBusiness AnimalShelter ArchiveOrganization AutomotiveBusiness AutoBodyShop AutoDealer
AutoPartsStore AutoRental AutoRepair AutoWash GasStation MotorcycleDealer MotorcycleRepair ChildCare Dentist
DryCleaningOrLaundry EmergencyService FireStation Hospital PoliceStation EmploymentAgency EntertainmentBusiness
AdultEntertainment AmusementPark ArtGallery Casino ComedyClub MovieTheater NightClub FinancialService
AccountingService AutomatedTeller BankOrCreditUnion InsuranceAgency FoodEstablishment Bakery BarOrPub Brewery
CafeOrCoffeeShop Distillery FastFoodRestaurant IceCreamShop Restaurant Winery GovernmentOffice PostOffice
HealthAndBeautyBusiness BeautySalon DaySpa HairSalon HealthClub NailSalon TattooParlor
HomeAndConstructionBusiness Electrician GeneralContractor HVACBusiness HousePainter Locksmith MovingCompany
Plumber RoofingContractor InternetCafe LegalService Attorney Notary Library LodgingBusiness BedAndBreakfast
Campground Hostel Hotel Motel Resort SkiResort VacationRental MedicalBusiness CommunityHealth Dermatology
DietNutrition Geriatric Gynecologic MedicalClinic Midwifery Nursing Obstetric Oncologic Optician Optometric
Otolaryngologic Pediatric Pharmacy Physician Physiotherapy PlasticSurgery Podiatric PrimaryCare Psychiatric
PublicHealth ProfessionalService RadioStation RealEstateAgent RecyclingCenter SelfStorage ShoppingCenter
SportsActivityLocation BowlingAlley ExerciseGym GolfCourse PublicSwimmingPool SportsClub StadiumOrArena
TennisComplex Store BikeStore BookStore ClothingStore ComputerStore ConvenienceStore DepartmentStore
ElectronicsStore Florist FurnitureStore GardenStore GroceryStore HardwareStore HobbyShop HomeGoodsStore
JewelryStore LiquorStore MensClothingStore MobilePhoneStore MovieRentalStore MusicStore OfficeEquipmentStore
OutletStore PawnShop PetStore ShoeStore SportingGoodsStore TireShop ToyStore WholesaleStore TelevisionStation
TouristInformationCenter TravelAgency`.split(/\s+/));

const DAYS = new Set(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'PublicHolidays']);
const TIME = /^([01]\d|2[0-4]):[0-5]\d(:[0-5]\d)?(Z|[+-]\d\d:?\d\d)?$/;

const list = (value) => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);
const short = (type) => String(type).replace(/^(https?:\/\/schema\.org\/|schema:)/i, '');

export function isLocalBusiness(node) {
  return list(node['@type']).some((t) => TYPES.has(short(t)));
}

export function collectBusinesses(data) {
  const found = [];
  const walk = (value) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    if (isLocalBusiness(value)) found.push(value);
    Object.values(value).forEach(walk);
  };
  walk(data);
  return found;
}

/** The first PostalAddress of a node, as plain strings. */
export function nodeAddress(node) {
  const address = list(node.address)[0];
  if (!address) return null;
  if (typeof address === 'string') return { text: address };
  const clean = {};
  for (const key of ['streetAddress', 'addressLocality', 'addressRegion', 'postalCode']) {
    const value = list(address[key])[0];
    if (value !== undefined && value !== '') clean[key] = String(value).trim();
  }
  return Object.keys(clean).length ? clean : null;
}

export function nodePhones(node) {
  return list(node.telephone).map(String).filter((v) => /\d/.test(v));
}

export function hoursProblems(node) {
  const problems = [];
  for (const spec of list(node.openingHoursSpecification)) {
    if (!spec || typeof spec !== 'object') continue;
    for (const key of ['opens', 'closes']) {
      const value = spec[key];
      if (value !== undefined && !TIME.test(String(value))) problems.push(`"${key}" is "${value}", use 24-hour time such as "09:00"`);
    }
    if ((spec.opens === undefined) !== (spec.closes === undefined)) problems.push('has only one of "opens" and "closes"');
    for (const day of list(spec.dayOfWeek)) {
      const name = short(typeof day === 'object' && day ? day['@id'] || day.name : day);
      if (!DAYS.has(name)) problems.push(`"${name}" is not a schema.org day, use names such as "Monday"`);
    }
  }
  return [...new Set(problems)];
}
