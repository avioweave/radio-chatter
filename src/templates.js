// Every call template in one place. Placeholders only: no place names, identifiers, frequencies or runways.
// Wording follows FAA AIM chapter 4 (self-announce, contact procedures), chapter 6 (distress and urgency),
// chapter 7 (automated weather), FAA Order JO 7110.65 chapter 10 (emergency information) and the FAA
// Airplane Flying Handbook (instructor coaching). A list means "pick one" for variety.
//
// Roles: pilot, unicom, awos, approach, guard, event, cockpit, instructor.

export const TEMPLATES = {
  // ---- CTAF self-announce (AIM 4-1-9): airport name at the start and the end, runway numbers, never "active runway".
  'ctaf.taxi': { role: 'pilot', t: [
    '{airportName} traffic, {callsign}, taxiing to runway {runway}, {airportName}',
    '{airportName} traffic, {callsign}, leaving the ramp, taxiing to runway {runway}, {airportName}',
  ] },
  'ctaf.departing': { role: 'pilot', t: '{airportName} traffic, {callsign}, departing runway {runway}, {departure}, {airportName}' },
  'ctaf.inbound': { role: 'pilot', t: [
    '{airportName} traffic, {callsign}, {distance} {direction}, {altitude}, inbound, will enter {entry} runway {runway}, {airportName}',
    '{airportName} traffic, {callsign}, {distance} {direction} of the field, {altitude}, descending, inbound for landing runway {runway}, {airportName}',
  ] },
  'ctaf.inboundLandmark': { role: 'pilot', t: '{airportName} traffic, {callsign}, over {landmark}, {altitude}, inbound for runway {runway}, {airportName}' },
  'ctaf.crosswind': { role: 'pilot', t: '{airportName} traffic, {callsign}, {side} crosswind runway {runway}, {airportName}' },
  'ctaf.downwind': { role: 'pilot', t: [
    '{airportName} traffic, {callsign}, {side} downwind runway {runway}, {intent}, {airportName}',
    '{airportName} traffic, {callsign}, midfield {side} downwind runway {runway}, {intent}, {airportName}',
  ] },
  'ctaf.base': { role: 'pilot', t: '{airportName} traffic, {callsign}, {side} base runway {runway}, {airportName}' },
  'ctaf.final': { role: 'pilot', t: [
    '{airportName} traffic, {callsign}, final runway {runway}, {intent}, {airportName}',
    '{airportName} traffic, {callsign}, short final runway {runway}, {airportName}',
  ] },
  'ctaf.clear': { role: 'pilot', t: '{airportName} traffic, {callsign}, clear of runway {runway}, {airportName}' },
  'ctaf.extend': { role: 'pilot', t: '{airportName} traffic, {callsign}, extending downwind for spacing, runway {runway}, {airportName}' },
  'ctaf.goAround': { role: 'pilot', t: '{airportName} traffic, {callsign}, going around runway {runway}, {airportName}' },
  'ctaf.wrongRunway': { role: 'pilot', t: '{callsign}, {otherCallsign}, be advised, traffic is using runway {runway}, wind favors runway {runway}' },
  'ctaf.parachute': { role: 'pilot', t: '{airportName} traffic, jump plane {callsign}, two minutes to jumpers away over the field, {altitude}, {airportName}' },
  'ctaf.emergencyLanding': { role: 'pilot', t: '{airportName} traffic, {callsign}, emergency, {nature}, landing runway {runway}, please clear the runway, {airportName}' },

  // ---- Plane to plane (on the CTAF, or the air-to-air frequency).
  'traffic.inSight': { role: 'pilot', t: [
    '{otherCallsign}, {callsign}, I have you in sight, I will follow you',
    '{callsign} has the {otherDescription} on {otherLeg} in sight, number two behind',
  ] },
  'traffic.lookingFor': { role: 'pilot', t: '{callsign}, looking for the {otherDescription} on {otherLeg}' },
  'traffic.sayPosition': { role: 'pilot', t: 'Aircraft calling {airportName} {otherLeg}, {callsign}, say your position' },
  'traffic.reply': { role: 'pilot', t: '{callsign} is {distance} {direction}, {altitude}' },
  'traffic.windCheckAsk': { role: 'pilot', t: 'Anybody on the ground at {airportName}, {callsign}, can you give me a wind check' },
  'traffic.windCheckReply': { role: 'pilot', t: [
    '{otherCallsign}, the sock is showing about {wind}, most of us are using runway {runway}',
    '{otherCallsign}, wind looks like {wind}, runway {runway}',
  ] },
  'traffic.thanks': { role: 'pilot', t: ['Thanks, {callsign}', 'Appreciate it, {callsign}'] },

  // ---- UNICOM (AIM 4-1-9): advisories only, never a clearance.
  'unicom.advisoryRequest': { role: 'pilot', t: '{airportName} unicom, {callsign}, {distance} {direction}, request airport advisory' },
  'unicom.advisory': { role: 'unicom', t: [
    '{callsign}, {airportName} unicom, wind {wind}, runway {runway} favored, {trafficNote}',
    '{callsign}, {airportName} unicom, wind is {wind}, most traffic using runway {runway}, altimeter {altimeter}, {trafficNote}',
  ] },
  'unicom.fuelRequest': { role: 'pilot', t: [
    '{airportName} unicom, {callsign}, inbound, request fuel, top off with {fuel}',
    '{airportName} unicom, {callsign}, can I get the fuel truck when I land, {fuel}',
  ] },
  'unicom.fuelReply': { role: 'unicom', t: [
    '{callsign}, roger, park on the {parking} and we will bring the truck out',
    '{callsign}, roger, the self serve pump is open, or we can send the truck, park on the {parking}',
  ] },
  'unicom.carRequest': { role: 'pilot', t: '{airportName} unicom, {callsign}, is the courtesy car available' },
  'unicom.carReply': { role: 'unicom', t: '{callsign}, the courtesy car is available, keys are at the front desk' },
  'unicom.parkingRequest': { role: 'pilot', t: '{airportName} unicom, {callsign}, where would you like transient parking' },
  'unicom.parkingReply': { role: 'unicom', t: '{callsign}, transient parking is on the {parking}, tie downs are open' },
  'unicom.radioCheck': { role: 'pilot', t: '{airportName} unicom, {callsign}, radio check' },
  'unicom.radioCheckReply': { role: 'unicom', t: '{callsign}, loud and clear' },

  // ---- Automated weather (AIM 7-1-10 broadcast format). Pieces are joined by awos.js.
  'awos.header': { role: 'awos', t: '{airportName} [[automated weather observation]], {time}' },
  'awos.wind': { role: 'awos', t: 'Wind {wind}' },
  'awos.visibility': { role: 'awos', t: 'Visibility {visibility}' },
  'awos.sky': { role: 'awos', t: '{sky}' },
  'awos.temps': { role: 'awos', t: 'Temperature {temperature}, dew point {dewpoint}' },
  'awos.altimeter': { role: 'awos', t: 'Altimeter {altimeter}' },
  'awos.densityAltitude': { role: 'awos', t: 'Density altitude {densityAltitude}' },
  'awos.remark': { role: 'awos', t: '{remark}' },
  'atis.header': { role: 'awos', t: '{airportName} information {letter}, {time}' },
  'atis.footer': { role: 'awos', t: 'Advise on initial contact you have information {letter}' },

  // ---- Flight following and handoffs (AIM 4-1-18, 4-2-3).
  'approach.request': { role: 'pilot', t: '{approachName}, {callsign}, VFR request' },
  'approach.goAhead': { role: 'approach', t: '{callsign}, {approachName}, go ahead' },
  'approach.details': { role: 'pilot', t: '{callsign} is a {description}, {distance} {direction} of {airportName}, {altitude}, request flight following to {destination}' },
  'approach.squawk': { role: 'approach', t: '{callsign}, squawk {squawk}, {altimeterSource} altimeter {altimeter}' },
  'approach.radarContact': { role: 'approach', t: '{callsign}, radar contact, {distance} {direction} of {airportName}, {altitude}, maintain VFR' },
  'approach.readback': { role: 'pilot', t: 'Squawk {squawk}, {callsignShort}' },
  'approach.traffic': { role: 'approach', t: '{callsign}, traffic, {clock}, {distance}, {otherDirection}bound, {otherDescription}, altitude indicates {otherAltitude}' },
  'approach.trafficReply': { role: 'pilot', t: ['Looking, {callsignShort}', 'Traffic in sight, {callsignShort}'] },
  'approach.handoff': { role: 'approach', t: '{callsign}, contact {nextName} on {nextFrequency}' },
  'approach.terminate': { role: 'approach', t: '{callsign}, {airportName} is at your {clock}, {distance}, radar service terminated, squawk VFR, frequency change approved' },
  'approach.terminateReply': { role: 'pilot', t: 'Squawk VFR, frequency change approved, {callsignShort}, good day' },

  // ---- Emergencies (AIM 6-3-1/6-3-2, JO 7110.65 10-2-1).
  'emergency.mayday': { role: 'pilot', t: '[[Mayday, mayday, mayday]], {facility}, {callsign}, {nature}, {position}, {altitude}, {intentions}' },
  'emergency.panpan': { role: 'pilot', t: '[[Pan pan, pan pan, pan pan]], {facility}, {callsign}, {nature}, {position}, {altitude}, {intentions}' },
  'emergency.ack': { role: 'approach', t: '{callsign}, {facility}, roger, [[say souls on board and fuel remaining]]' },
  'emergency.info': { role: 'pilot', t: '{souls} on board, {fuel} of fuel, {callsignShort}' },
  'emergency.squawk': { role: 'approach', t: '{callsign}, squawk {squawk}' },
  'emergency.vector': { role: 'approach', t: '{callsign}, nearest airport is {nearestName}, {clock}, {distance}, turn {turnDir} heading {heading}' },
  'emergency.vectorReadback': { role: 'pilot', t: '{turnDirCap} heading {heading}, {callsignShort}' },
  'emergency.fieldInSight': { role: 'pilot', t: '{callsignShort}, field in sight' },
  'emergency.handoff': { role: 'approach', t: '{callsign}, roger, {nearestName} is uncontrolled, emergency services are being notified, frequency change approved, [[report down safely on this frequency if able]]' },
  'emergency.downSafe': { role: 'pilot', t: '{facility}, {callsignShort}, down safely, thanks for the help' },
  'emergency.closing': { role: 'approach', t: '{callsignShort}, glad to hear it, good day' },
  'emergency.cancel': { role: 'pilot', t: '{facility}, {callsignShort}, problem resolved, cancel the emergency, continuing to {destination}' },
  'emergency.cancelAck': { role: 'approach', t: '{callsignShort}, roger, emergency canceled, squawk {squawk}' },

  // ---- Airspace warnings.
  'airspace.atc': { role: 'approach', t: [
    '{callsign}, {facility}, you are {distance} {direction} of {areaName}, which is active, turn {turnDir} heading {heading} immediately',
    '{callsign}, {facility}, [[traffic alert]], {areaName} ahead, {distance}, turn {turnDir} heading {heading}',
  ] },
  'airspace.atcReadback': { role: 'pilot', t: '{turnDirCap} heading {heading}, {callsignShort}' },
  'airspace.class': { role: 'approach', t: '{callsign}, {facility}, [[remain clear of]] {areaName}, {distance} {direction}' },
  'airspace.guard': { role: 'guard', t: 'Aircraft {distance} {direction} of {areaName}, {altitude}, [[this is a radio broadcast on guard]], you are approaching {areaName}, turn {turnDir} heading {heading} immediately, contact {facility} on {facilityFrequency}' },
  'airspace.park': { role: 'instructor', t: 'We are over {areaName}, [[the advice is two thousand feet above the ground or higher]], let us climb or go around it' },

  // ---- Target drop event (a coordinator on a temporary frequency; plausible fiction, no clearances).
  'event.brief': { role: 'event', t: '{eventName} aircraft, this is {coordinator}, the drop zone is clear of people, drop runs from the {runFrom}, call one mile out' },
  'event.oneMile': { role: 'pilot', t: '{coordinator}, {callsign}, one mile out for the drop' },
  'event.ready': { role: 'event', t: '{callsignShort}, {coordinator}, field is clear, [[drop at your discretion]]' },
  'event.away': { role: 'pilot', t: '{callsignShort}, away' },
  'event.hit': { role: 'event', t: [
    '{callsignShort}, that is in the {ring}, {feet} feet from the center',
    '{callsignShort}, nice drop, {ring}, {feet} feet',
  ] },
  'event.bullseye': { role: 'event', t: '{callsignShort}, [[bullseye]], {feet} feet from the center, the crowd loved it' },
  'event.miss': { role: 'event', t: '{callsignShort}, miss, about {feet} feet {longShort} and {side}' },
  'event.next': { role: 'event', t: '{callsignShort}, you are next, call one mile out' },

  // ---- Cockpit voices. Only profiles that would have them get them (cockpit.js).
  'cockpit.traffic': { role: 'cockpit', t: '[[Traffic]], {clock}, {highLow}, {distance}' },
  'cockpit.trafficShort': { role: 'cockpit', t: '[[Traffic, traffic]]' },
  'cockpit.terrainCaution': { role: 'cockpit', t: '[[Caution, terrain]]' },
  'cockpit.terrainPullUp': { role: 'cockpit', t: '[[Terrain, terrain, pull up]]' },
  'cockpit.fiveHundred': { role: 'cockpit', t: '[[Five hundred]]' },
  'cockpit.minimums': { role: 'cockpit', t: '[[Minimums]]' },
  'cockpit.autopilot': { role: 'cockpit', t: '[[Autopilot]]' },
  'cockpit.altitude': { role: 'cockpit', t: '[[Altitude]]' },
  'cockpit.airspaceAhead': { role: 'cockpit', t: '[[Airspace ahead]]' },

  // ---- Instructor (FAA-H-8083-3 standards). Intercom, no radio static.
  'coach.fast': { role: 'instructor', t: '[[Watch your airspeed]], you are {knots} knots fast' },
  'coach.slow': { role: 'instructor', t: '[[Watch your airspeed]], you are {knots} knots slow, nose down a little' },
  'coach.rightRudder': { role: 'instructor', t: ['[[Right rudder]]', '[[More right rudder, keep the ball centered]]'] },
  'coach.leftRudder': { role: 'instructor', t: '[[Step on the ball, a little left rudder]]' },
  'coach.high': { role: 'instructor', t: 'You are {feet} feet high, pattern altitude is {patternAltitude}' },
  'coach.low': { role: 'instructor', t: 'You are {feet} feet low, pattern altitude is {patternAltitude}' },
  'coach.bank': { role: 'instructor', t: '[[Shallow that bank, no steeper than thirty degrees in the pattern]]' },
  'coach.checklist': { role: 'instructor', t: '[[You skipped the before landing checklist]]' },
  'coach.flapSpeed': { role: 'instructor', t: '[[Too fast for flaps, slow down before you put them out]]' },
  'coach.announce': { role: 'instructor', t: 'You did not announce your {leg}, tell the traffic where you are' },
  'coach.airportName': { role: 'instructor', t: '[[Say the airport name at the start and the end of every call]]' },
  'coach.activeRunway': { role: 'instructor', t: '[[Say the runway number, not active runway]]' },
  'coach.taxiSpeed': { role: 'instructor', t: '[[Slow down, taxi no faster than a brisk walk]]' },
  'coach.runup': { role: 'instructor', t: '[[Hold on, we have not done the run up yet]]' },
  'coach.windTaxi': { role: 'instructor', t: '[[Watch the wind, position the controls for it while we taxi]]' },
  'coach.centerline': { role: 'instructor', t: '[[Stay on the centerline]]' },
  'coach.goodLanding': { role: 'instructor', t: ['[[Nice landing, right on the centerline]]', '[[Good job, that was a smooth one]]'] },
  'coach.goodSpeed': { role: 'instructor', t: '[[Good airspeed control on that approach]]' },
  'coach.goAround': { role: 'instructor', t: '[[That approach is not stable, go around]]' },
  'coach.carbHeat': { role: 'instructor', t: '[[Remember carburetor heat when you pull the power back]]' },
};

/** Every template string for a kind (a list even when there is one). */
export function variants(kind) {
  const entry = TEMPLATES[kind];
  if (!entry) throw new Error(`unknown call kind: ${kind}`);
  return Array.isArray(entry.t) ? entry.t : [entry.t];
}
