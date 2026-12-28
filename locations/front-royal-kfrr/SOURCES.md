# Sources: Front Royal-Warren County Airport pack

This pack is a worked example of a real place built only from public, US government (public domain) data.
It is **not for navigation**: frequencies and procedures change every 56-day chart cycle. Check the current FAA
Chart Supplement before flying.

Data current for the FAA chart cycle 24 Dec 2026 to 21 Jan 2027 (retrieved 28 Dec 2026).

## Airport facts

| Field in `location.json` | Value | Source |
| --- | --- | --- |
| `airport.ident`, `airport.name` | KFRR (FAA LID FRR), Front Royal-Warren County | [1], [2] |
| `airport.position` | 38-55-03.044 N, 78-15-12.144 W | [1] |
| `airport.elevationFt` | 703.6 ft, rounded to 704 | [1], [2] |
| `airport.magVarWest` | 10° W (2005 epoch, as published) | [1] |
| `airport.towered` | false (no tower; CTAF) | [1] |
| `airport.attended` | 0800-1700 local, from the airport data record [1]. **Conflict:** the Chart Supplement [2] says "Attended 1300-0000Z‡", which is 0800-1900 local standard time. The pack keeps the shorter 0800-1700; check with the airport. | [1], [2] |
| `airport.fuel` | 100LL | [1] |
| `airport.lighting` | "ACTVT MIRL RWY 10/28 - CTAF": the medium intensity edge lights are pilot-controlled on the CTAF | [1]; how keying works: [5] AIM 2-1-8 |
| `airport.runways` | Runway 10/28, 3,008 x 75 ft asphalt; true alignment 087°/267°; threshold positions; left traffic both ends, right traffic for gyrocopters, ultralights and gliders | [1] |
| `ends[].headingMag` | 097° / 277°: true alignment plus 10° W variation (derived) | [1] |
| `airport.remarks` | Glider operations; parachute operations; deer and geese; noise abatement procedures in effect | [1] |
| `airport.patternAltitudeFt` | 1,700 ft MSL: **derived**, the AIM's 1,000 ft above field elevation for propeller aircraft (AIM 4-3-3). The published data does not list a pattern altitude. | [5] |
| `frequencies.ctaf`, `frequencies.unicom` | 123.0 | [1], [2] |
| `frequencies.awos` | AWOS-3, 121.85 | [1], [2] |
| `frequencies.approach` | Potomac Approach/Departure, 120.45 | [1] |
| `nearbyFields` | KOKV Winchester Regional, AWOS-3PT 124.85, 14.4 nm; KLUA Luray Caverns, AWOS-3 118.275, 19.0 nm; positions from the FAA airport layer | [1], [3] |
| `landmarks` "the Linden VOR" | LDN VORTAC, 114.3 (position from the FAA NAVAID layer) | [1], [3] |
| `landmarks` "Front Royal town" | Internal point of Census place 5129968 (Front Royal town) | [7] |

The airport manager's name and phone numbers that appear in [1] are deliberately not copied.

## Airspace around the county (checked against FAA data)

Checked by intersecting the Census county boundary of Warren County, Virginia (GEOID 51187) [7] with the FAA
aeronautical data layers [3]:

- **Special use airspace (restricted, prohibited, MOA, warning, alert): none over Warren County.** The FAA Special
  Use Airspace layer has no area intersecting the county. The nearest are R-6608A/B/C (Quantico) about 28 nm from
  the county line and 37 nm from the field, the "DEMO" MOAs near Quantico about 28 nm away, and P-40 / R-4009
  (Thurmont, MD) about 44 nm away. No prohibited area intersects the county. [3]
- **National defense TFR areas (permanent layer): none intersect the county.** [3]
- **DC SFRA: outside the county.** The SFRA is a 30 nm radius of the DCA VOR/DME (38°51'34" N, 77°02'11" W),
  surface to (not including) FL180 [4]. The closest point of the county boundary is 45.8 nm from that point, so the
  SFRA edge is about 16 nm east of the county; the field is 57 nm from the DCA VOR. [4], [7]
- **Washington Tri-Area Class B: outside the county.** The nearest Class B shelf (floor 4,500 ft) is about 5.4 nm
  east of the county line and 16.8 nm from the field. [3]
- **Dulles Mode C veil: does reach the east edge of the county.** The 30 nm veil around KIAD intersects the county
  (not the field, which is about 7 nm outside it). Inside the veil a transponder with altitude reporting is
  required (14 CFR 91.215). [3]
- Class E airspace beginning at 700 ft above the surface surrounds the field. [3]
- A military training route segment (identifier 720, charted at 7,000 ft) crosses the county; it is not special use
  airspace and the pack does not model it. [3]

## Shenandoah National Park

- The NPS Land Resources boundary service shows Shenandoah National Park (SHEN) inside Warren County, as are parts
  of Cedar Creek and Belle Grove National Historical Park and the Appalachian National Scenic Trail. [6]
- The park polygon in the pack is the park's northern district (south of latitude 38.6° excluded), simplified to
  71 points from the NPS boundary. [6]
- FAA Advisory Circular AC 91-36D asks pilots over noise-sensitive areas such as national parks to "make every
  effort to fly not less than 2,000 feet above ground level (AGL), weather permitting". It is advice, not a
  regulation, and does not apply where it would conflict with regulations, ATC, or safety. [8]

## Fiction in this pack

- **Pumpkin Drop** (the `events` entry): fiction, written as plausible. The frequency (122.9 is listed in AIM Table
  4-1-2 as a MULTICOM frequency for "activities of a temporary, seasonal, emergency nature"), the coordinator's
  call name, the target spot and the scoring rings are all made up. [5]
- `traffic` (callsign mix, pattern speeds), `prevailingWindDir` and `calmRunway` are guesses for believable chatter.

## References

1. FAA NFDC Airport Data, FRR: https://nfdc.faa.gov/nfdcApps/services/ajv5/airportDisplay.jsp?airportId=FRR
2. FAA Chart Supplement, Northeast, effective 24 Dec 2026, page with Front Royal-Warren Co (FRR)(KFRR): https://aeronav.faa.gov/afd/24DEC2026/NE_350_24DEC2026.pdf (CTAF/UNICOM 123.0, AWOS-3 121.85, Potomac App/Dep 120.45, MIRL activated on CTAF, 100LL, remarks)
3. FAA Aeronautical Data Delivery Service (ADDS) open data layers: Special_Use_Airspace, Class_Airspace, Prohibited_Areas,
   National_Defense_Airspace_TFR_Areas, MTRSegment, US_Airport, NAVAIDSystem:
   https://adds-faa.opendata.arcgis.com/
4. 14 CFR 93.335, Washington, DC Metropolitan Area Special Flight Rules Area: https://www.ecfr.gov/current/title-14/chapter-I/subchapter-F/part-93/subpart-V/section-93.335
5. FAA Aeronautical Information Manual (AIM): 2-1-8 pilot control of airport lighting, 4-1-9 traffic advisory practices at airports without operating control towers, Table 4-1-2 UNICOM/MULTICOM frequency usage, 4-3-3 traffic patterns: https://www.faa.gov/air_traffic/publications/atpubs/aim_html/
6. National Park Service, Land Resources Division boundary service: https://services1.arcgis.com/fBc8EJBxQRMcHlei/arcgis/rest/services/NPS_Land_Resources_Division_Boundary_and_Tract_Data_Service/FeatureServer/2
7. US Census Bureau TIGERweb (county 51187, place 5129968): https://tigerweb.geo.census.gov/
8. FAA Advisory Circular AC 91-36D, VFR Flight Near Noise-Sensitive Areas: https://www.faa.gov/documentLibrary/media/Advisory_Circular/AC_91-36D.pdf
