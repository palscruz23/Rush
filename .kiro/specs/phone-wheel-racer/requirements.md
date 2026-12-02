# Requirements: Phone-as-wheel arcade racer

## R1 Pairing
1. WHEN the TV page loads, THE SYSTEM SHALL create a room with a 4-letter code and show a QR code and the join URL.
2. WHEN a phone opens the join URL or enters the code, THE SYSTEM SHALL link it to that room and tell the TV.
3. IF the room code does not exist, THEN THE SYSTEM SHALL show an error on the phone and not connect.
4. WHEN the TV disconnects, THE SYSTEM SHALL tell phones and return them to the join screen.

## R2 Steering
1. WHEN the player tilts the phone like a wheel, THE SYSTEM SHALL steer the car proportionally, with a small dead zone and full lock at about 40 degrees.
2. WHEN the player taps RECENTER or START, THE SYSTEM SHALL use the current pose as straight ahead.
3. IF no motion data arrives within 2 seconds of joining, THEN THE SYSTEM SHALL switch to touch steering buttons.
4. THE SYSTEM SHALL use the right thumb zone for gas and the left for brake.

## R3 Race
1. WHEN the driver presses START, THE SYSTEM SHALL run a 3-2-1 countdown, then start the race.
2. THE SYSTEM SHALL run 3 laps with a countdown timer; each completed lap adds bonus time.
3. WHEN time reaches zero, THE SYSTEM SHALL end the race with TIME UP.
4. WHEN the car hits traffic or roadside objects, THE SYSTEM SHALL slow the car, shake the screen, and vibrate the phone where supported.
5. WHEN the car leaves the road, THE SYSTEM SHALL cap its speed.

## R4 Safety
1. THE SYSTEM SHALL ignore any phone message other than `in` and `start`, and clamp numeric inputs.
2. THE SYSTEM SHALL serve only files under `public/`.
