import {
	type FieldPlan,
	fieldCentreVelocity,
	fieldRocks,
	rockPose,
	systemFields,
} from "./asteroid-field";
import { authoredRockShapes, buildStandInRocks } from "./asteroid-model";
import {
	type BridgeSeat,
	type CabinId,
	cabinForHull,
	cockpitEyeKm,
} from "./cockpit-eye";
import { cockpitHullBlocker } from "./cockpit-hull-rays";
import { COCKPIT_OCCLUSION, cockpitSeenParts } from "./cockpit-occlusion-table";
import { accountOf, withAccount } from "./commodity-pools";
import {
	type DepositKey,
	type DepositRow,
	debitAt,
	depositKey,
	SURVEY_LIFETIME_H,
} from "./deposit-state";
import { DrillCameraScreen } from "./drill-camera-screen";
import { poseLongwallDrill } from "./drill-pose";
import { prebuildRockPieces, setRockShapeSource } from "./field-collision";
import { fieldContactsAt, nearestFieldPlan } from "./field-contact";
import type { FieldDiscoveryMotion } from "./field-discovery";
import { FieldDraw } from "./field-draw";
import { pxPerRadianFor, rockArchetype } from "./field-lod";
import { ArmedFireGroup, fireGroups } from "./fire-group";
import {
	type FlightLeg,
	forwardFlightLeg,
	newFlightLeg,
	type ScanFacts,
} from "./flight-leg";
import { fitExterior } from "./hardpoint-exterior";
import { registerFittingPreview } from "./hardpoint-preview";
import {
	INTERIOR_SLICE_MS,
	nextInteriorFrame,
	runInteriorSlices,
} from "./interior-install";
import type { InteriorLods } from "./interior-lod";
import { fittedDps } from "./kill-credit";
import type { Ladder } from "./ladder";
import {
	glassTracerIndices,
	groupLaserRates,
	groupMuzzleIndices,
	hardpointKeys,
	miningBeamRays,
} from "./laser-modules";
import {
	equipmentNames,
	fitted,
	fittedCapacity,
	fittingSaleValue,
	freeSlot,
	type Loadout,
	makeModule,
	moduleRow,
	parseModule,
	repeatableEquipment,
	stepFuelScoop,
	stockLoadout,
} from "./loadout";
import {
	fineFigures,
	MINER_FACE_SCREENS,
	MINER_FACE_TITLES,
	type MinerFaceScreen,
	type MinerFaceState,
	minerFaceRows,
} from "./miner-faces";
import {
	drawEnemyBeam,
	drawLaserImpact,
	drawTracerSegments,
	type TracerSegment,
} from "./laser-canvas";
import { laserPhase } from "./laser-look";
import { impactRadiusPx, mountBeamStrokes } from "./mining-beam";
import { oreCapacityLabel } from "./mining-capacity";
import { MissileCombat, missileVisible } from "./missile-combat";
import {
	fittedEcm,
	MISSILE,
	type Missile,
	type MissileTarget,
	missileAmmo,
	stepMissile,
} from "./missiles";
import { poseMatchesBinding, replayMissingShipment } from "./missing-shipment";
import { advanceIncident } from "./incident-time";
import {
	investigateShipment,
	type ShipmentInvestigationInput,
	shipmentReports,
	type ShipmentReport,
	type VisitedShipmentQuote,
} from "./missing-shipment-careers";
import {
	recordBeaconSweep,
	recordCarrierRelay,
	recordDestinationReport,
	relayLogLines as shipmentRelayLogLines,
} from "./missing-shipment-clues";
import {
	quoteShipmentClaim,
	ShipmentHandoverQueue,
	type ShipmentStep,
	type ShipmentPort,
	type ShipmentTransfer,
	shipmentHandoffs,
} from "./missing-shipment-handoff";
import { custodyTonnesAboard } from "./missing-shipment-hold";
import { openShipmentIn } from "./missing-shipment-rows";
import type { PassagePilot } from "./survivor-passage";
import {
	missingShipmentReading,
	missingShipmentWreck,
} from "./missing-shipment-wreck";
import {
	ALL_MODELS,
	isAuthoredHullModel,
	type ModelId,
	modelLoaders,
	ON_DEMAND_MODELS,
	OUTPOST_MODELS,
	REFINERY_MODELS,
	SHIPYARD_MODELS,
} from "./model-catalog";
import { ModelQueue } from "./model-queue";
import { generateNebulae, nebulaView } from "./nebula";
import {
	type NebulaBakeJob,
	nebulaOptions,
	startNebulaBake,
} from "./nebula-bake";
import {
	armedNpc,
	npcFitSeed,
	npcFittingDrop,
	npcLoadout,
} from "./npc-loadout";
import { GRADE_NAME, oreCargoName, oreTonnes } from "./ore-goods";
import { outfittingScreen } from "./outfitting";
import { selectRaiderFit } from "./raider-strength-match";
import { dropFittingCanister } from "./raider-wreck";
import { getRockHeightfields, ROCK_ASSETS } from "./rock-assets";
import {
	ANCHOR,
	anchorAllowed,
	beginDrillCut,
	DRILL,
	DRILL_RATES,
	type DrillContact,
	type DrillStop,
	debitDeep,
	drillContact,
	drillFaceKm,
	FINE,
	FINE_STICK,
	fineDemand,
	fineReadout,
	longwallFrame,
	rescaleThrottle,
	seatBlend,
	seatPose,
	shipFrameM,
	shipPointKm,
	stepDrillCut,
	stepDrillSurface,
	stepFeed,
	stepSpin,
	strutReach,
} from "./rock-drill";
import {
	type Anchor,
	beamHit,
	beginCut,
	type Cut,
	debitSurface,
	FRAGMENT_REFUSAL_NOTICE,
	type Fragment,
	firstHitExtraction,
	fragmentAt,
	oreShare,
	prototypeMiningLaserSlot,
	pullFragment,
	type RockShape,
	releaseFragment,
	stepCut,
	stepFragments,
} from "./rock-extraction";
import { radiusAt } from "./rock-heightfields";
import { rockPiecesThread } from "./rock-pieces-thread";
import {
	beginSurveyHold,
	type OreFamily,
	type RockContents,
	rockContents,
	SURVEY,
	type SurveyHold,
	stepSurveyHold,
	surveyCompleted,
	surveyFigures,
	surveyReading,
} from "./rock-survey";
import {
	edgeAngleOff,
	type FieldRocks,
	frontRock,
	isRockTargetId,
	nearRocks,
	ROCK_CYCLE_MAX,
	ROCK_DROP_KM,
	type RockRef,
	resolveRock,
	rockContact,
	rockDirectionNow,
	rockLocalVector,
} from "./rock-target";
import { cockpitDrillView, cockpitHullSource } from "./ship-mesh";
import { lightShipsByWorkLights, type YardWorkLight } from "./ship-work-light";
import {
	commanderFuelCapacityLy,
	commanderJumpRangeLy,
} from "./station-commerce";
import { refreshStationInteriorKitAsync } from "./station-interior-mesh";
import {
	bootModelIds,
	systemModelIds,
	trafficRosterHulls,
} from "./system-models";
import { discoverNearbyFields } from "./world-state";
/**
 * The renderer: three layers, one camera orientation, camera always at the
 * origin.
 *
 * ## The architecture, and where it comes from
 *
 * This is the scale research's recommendation
 * (`docs/research/space-scale-rendering.md`) built out, not a fresh design. The
 * three rules it settles:
 *
 * 1. **The camera never moves.** It sits at (0,0,0) and only rotates. Every
 *    frame, each visible entity is placed at `simPos - simCameraPos`, computed
 *    in float64 in `sim.ts` and handed to the scene graph as a small number.
 *    This is camera-relative rendering rather than threshold rebasing: with
 *    tens of nearby objects the per-frame cost is nothing, and it has no rebase
 *    *event* to get wrong — no stale cached world positions, no shadow pop.
 * 2. **The scene graph is display only.** Nothing reads a position back out of
 *    an `Object3D`. The authoritative numbers live in `sim.ts`, which cannot
 *    import Three.js.
 * 3. **Three depth layers, drawn back to front with depth cleared between.**
 *    Background (stars, no depth at all), far (bodies at `FAR_SCALE`), near
 *    (ships and stations at 1:1 km). Each layer's near:far ratio stays inside
 *    what a 24-bit depth buffer carries, which is why
 *    `logarithmicDepthBuffer` is off — it would cost several milliseconds a
 *    frame to solve a problem this scheme does not have.
 *
 * The layers are three `RenderPass`es in one `EffectComposer` rather than three
 * `renderer.render()` calls, because the bloom has to see the composite: a
 * star's glow spilling over a planet's limb is the whole reason bloom is here,
 * and per-layer post-processing would composite the glow behind it.
 *
 * ## The layer a body draws in
 *
 * Its **distance**, not its kind. Every body is drawn in the near layer within
 * `HANDOFF_KM` of the camera and in the far layer beyond it, with a hysteresis
 * band so a body sitting on the threshold does not swap every frame.
 *
 * This replaced a fixed split — planets far, stations near — which was correct
 * for a scaffold whose ship was parked 40 km off its only station and wrong the
 * moment the real generator landed: a system's stations orbit planets an AU or
 * more from the arrival point, and 1 AU drawn at 1:1 is fifty thousand times
 * past the near camera's far plane. The fixed rule did not render them badly,
 * it rendered nothing.
 *
 * Apparent size survives the swap because `FAR_SCALE` multiplies a body's
 * position *and* its radius, so the angle it subtends is the same on both
 * sides. `scripts/probe-handoff.mjs` is spec §9.10 measuring exactly that, and
 * it is the check this content finally made possible.
 *
 * ## Cross-scale visibility
 *
 * The approach pass clears far depth and the near pass clears approach depth. A
 * local ship or station therefore always draws over a close massive body; exact
 * physical occlusion across scales needs depth reconstruction and is outside
 * Issue #47. Cruise stops well outside surface gameplay, including the 5 km
 * approach-camera near clip, so this pass is an approach view rather than a
 * landing renderer.
 *
 * ## What is a placeholder
 *
 * The flight controls. Yaw, pitch, roll and throttle on the keyboard, feeding
 * `stepShip`'s stand-in integrator. #5 resolved the flight model to assisted
 * Newtonian and none of it is built; this is what makes the game something you
 * can fly around in meanwhile, and it is expected to be deleted rather than
 * tuned.
 */

import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
/**
 * Static, unlike `frame-attribution` below.
 *
 * The controller is a few hundred bytes of arithmetic with no Three.js and no
 * WebGL, and the settings row that switches it on has to be answerable on the
 * frame it is read. The sampler stays dynamic because *it* is the thing #223's
 * item 6 keeps off the default route.
 */
import {
	type AdaptiveDiagnostics,
	AdaptiveResolution,
	displaySignature,
	nearestRung,
	RENDER_SCALE_LADDER,
} from "./adaptive-resolution";
import {
	type ArcPlay,
	type ArcStepOffer,
	arcsOnDock,
	leadsAt,
} from "./arc-play";
import type { ArcWorld } from "./arcs";
import {
	berthCentre,
	LAUNCH_CLEAR_HULL_LENGTHS,
	LAUNCH_EXIT_KMS,
	recomposeDirection,
} from "./arrival";
import { ArrivalRift } from "./arrival-rift";
import { AttitudeFollower, noseTurnStick } from "./attitude-hold";
import { AudioFX } from "./audio";
import { BUSES, type Cue, type NotifyTone } from "./audio-cue";
import { armAudioUnlock } from "./audio-unlock";
import {
	faintField,
	STAR_PIXEL_SCALE,
	STAR_POINT_GLSL,
	type StarField,
	starCorePx,
	systemField,
} from "./backdrop";
import { loadLayout, saveLayout } from "./binding-store";
import {
	type BootMark,
	bootPieceOwed,
	leaveBootMark,
	takeBootMark,
} from "./boot-piece";
import {
	CABIN_FAR_KM,
	CABIN_NEAR_KM,
	type CabinLightState,
	cabinLightInto,
	newCabinLightState,
} from "./cabin-pass";
import {
	CabinPlanetshine,
	COURIER_PLANETSHINE_GAIN,
	largestApparentPlanet,
} from "./cabin-planetshine";
import type { CaptureModalHandle } from "./capture-modal";
import {
	NO_DOCKING_COMPUTER_TEXT,
	NO_SCOOP_DOCK_NOTICE,
	nextScoopNotice,
	SCOOP_NOTICE_S,
	SCOOP_REFUSAL_TEXT,
	scoopExit,
} from "./cargo-notice";
import { carrierManifest } from "./carrier-manifest";
import { carrierName } from "./carrier-name";
import {
	beginScanHold,
	type CarrierReading,
	carrierReading,
	type ScanConsoleReadout,
	type ScanSubject,
	scanCompleted,
	scanConeHeld,
	scanFitted,
	scanInRange,
	scanProgress,
	scanRefusal,
	scanStandoff,
	stepScanHold,
} from "./carrier-scan";
import {
	type CarrierStanding,
	carrierInstanceSeed,
	carrierStanding,
} from "./carrier-standing";
import {
	CHARGE_NOTICE_S,
	chargeExit,
	chargeLogText,
	nextChargeNotice,
} from "./charge-notice";
import {
	clampElevation,
	clampZoom,
	ORBIT_ASTERN,
	orbitByPointer,
	orbitOffsetKm,
	orbitRotation,
	pointerOwner,
	zoomOrbit,
} from "./chase-orbit";
import {
	beamSegments,
	muzzlesWorld,
	projectSegment,
	shipCuesShown,
	weaponRay,
} from "./chase-view";
import {
	type CourseCue,
	chargeReadsEmpty,
	courseCue,
	courseCueWidest,
	type FloorCell,
	type FloorTone,
	flightFloorCells,
	flightFloorWidest,
	type HeadLook,
	jumpRefusalText,
	type NavBody,
	type NavFilter,
	type NavRow,
	projectNavTargets,
	projectScannerContacts,
	SCANNER_RANGE_KM,
	type ScannerContact,
	targetArrowBearingDeg,
} from "./cockpit";
import {
	buildAuthoredCabin,
	buildPerimeterLamps,
	COCKPIT_MODEL_KM_PER_M,
	cabinConsoleLamps,
	carriedConsoleLamp,
	cockpitModelReady,
	containedFace,
	MINER_SEAT_OFFSET_M,
	releaseAuthoredCabin,
	SCANNER_FACE_KM,
	type ScreenFrame,
	screenMount,
} from "./cockpit-model";
import {
	applyCockpitQuality,
	COCKPIT_EMISSIVE_INTENSITIES,
	cockpitForm,
	cockpitMaterial,
	registerKeyLight,
} from "./cockpit-surface";
import {
	hullBox,
	impactDamage,
	type Primitive,
	RESTITUTION,
	reachKm,
	SEPARATION_KM,
	shipPose,
	shipPrimitives,
	V_SCRAPE_KMS,
} from "./collision";
import { CombatPrototypeRig } from "./combat-rig";
import {
	type CommandId,
	capturedTrigger,
	codeKey,
	commandById,
	isHeld,
	LAYOUT_NAMES,
	type Layout,
	type LayoutName,
	type PadAnalog,
	type PadMoment,
	rebind,
	resolveKey,
	resolvePad,
	shippedOf,
	type Trigger,
	unboundChordKey,
	VENT_COMMANDS,
} from "./commands";
import { clearOfBlock } from "./comms-block";
import { CommsControl, shipOfParty } from "./comms-control";
import { type CommsGlass, mountCommsGlass } from "./comms-glass";
import {
	HAIL_RANGE_KM,
	type HailTarget,
	type Presence,
	type SpeakerFacts,
	shipPartyId,
} from "./conversation";
import { STATION_DOES, TOO_FAR_TO_DOCK, tradeOf, voiced } from "./pilot-lines";
import { WHEEL_AT_REST, wheelStep } from "./wheel-steps";
import {
	COMMS_LINES,
	type CommsLineId,
	clearanceLine,
	ejectWarningLine,
	ratingLineId,
	rungSpokenLines,
	voiceArms,
} from "./comms";
import {
	numbersSpace,
	prepareMachineLines,
	prewarmComms,
	prewarmFirst,
	prewarmNeural,
	renderLine,
	renderNumbersAhead,
	sayLine,
	sayLines,
	sayNumbers,
	stationVoices,
	useNeuralVoice,
} from "./comms-voice";
import {
	clearanceTone,
	consoleSoundArms,
	focusCue,
	type NotifyGate,
	notifyCue,
	pressCue,
	QUIET_NOTIFY,
} from "./console-sound";
import {
	type ControlsCatalogue,
	controlsCatalogue,
} from "./controls-catalogue";
import {
	COMMANDER_ACTION,
	controlsKeyMove,
	restoreOnTabPick,
	SETTINGS_ACTION,
} from "./controls-reference";
import {
	advanceCruise,
	CHARGE_REGEN_AU_PER_S,
	type CruiseParams,
	chargeAfterRegen,
	chargeAfterTravel,
	closestApproachKm,
	DEFAULT_CRUISE,
	exitVelocity,
	HOST_CLEARANCE_KM,
	legSeconds,
	type Mass,
	SURFACE_MARGIN,
} from "./cruise";
import { beginCruiseGuidance, stepCruiseGuidance } from "./cruise-guidance";
import {
	type DeathCause,
	type DeathWake,
	type DestructionCause,
	destructionText,
	ejectWarningText,
	wakeText,
} from "./death-cost";
import { tetherOffset, tetherPose } from "./derelict";
import {
	buildDerelictMesh,
	buildWreckContainer,
	disposeDerelict,
	disposeWreckContainer,
} from "./derelict-mesh";
import {
	type DisplayContact,
	isDisplayContact,
	relativeLabel,
	type ScanStandoff,
	targetAgeLabel,
	targetDesignation,
	trafficDivertCue,
} from "./display-contact";
// #396: who heard it, and what the victim said. Its own module because the
// question is the victim's, and `legal.ts` is the law's.
import { type EarshotStation, hailText } from "./distress";
import {
	berthOf,
	canSkipTraversal,
	collisionExempt,
	type DockPhase,
	type DockSession,
	enterArrival,
	flightLive,
	interiorOfStation,
	newDockSession,
	requestLaunch,
	skipTraversal,
	stepDockedWorld,
} from "./dock-session";
import {
	type ApertureFrame,
	AXIS_TOLERANCE_DEG,
	attemptEntry,
	type Clearance,
	DOCKING_COMPUTER,
	type DockingState,
	type EntryOutcome,
	type EntryPose,
	frameAtPhase,
	grantLive,
	newDockingState,
	offAxisKm,
	orthonormalise,
	ROLL_TOLERANCE_DEG,
	releaseBerth,
	requestClearance,
	slotBasis,
	TRAVERSAL_SECONDS_DEEP,
	TRAVERSAL_SECONDS_NEAR,
	tickDocking,
	V_GATE_KMS,
	VICINITY_KM,
} from "./docking";
import {
	type DisengageHow,
	DockingComputer,
	flyComputer,
} from "./docking-computer";
import {
	DIRECTOR_RANGE_KM,
	type DirectorLaneWait,
	type DirectorState,
	directorEngaged,
	dockingDirector,
	LANE_WAIT_REASON,
	withLaneWait,
} from "./docking-director";
import {
	computerNotice,
	type DockingNotice,
	entryNotice,
	stepDockingNotice,
} from "./docking-notice";
import { TUNNEL_RINGS } from "./docking-tunnel";
import {
	buildTunnelLines,
	type TunnelLineStyle,
	writeTunnelLines,
} from "./docking-tunnel-mesh";
import { DOMAIN } from "./domains";
import { type DuelPilot, type PlayerShot, raiderInSights } from "./duel";
import {
	duelBandCells,
	duelConsoleReadout,
	onTargetMark,
	raiderCueTone,
	showDuelRow,
	targetConditionLine,
	targetConditionWidest,
} from "./duel-hud";
import { isEditable } from "./editable-target";
import {
	EJECT_DOCKED_SENTENCE,
	EJECT_IDLE,
	EJECT_REFUSED_S,
	type EjectHold,
	ejectArming,
	ejectArmingText,
	idleEjectHold,
} from "./eject";
import { EjectControl } from "./eject-control";
import {
	defenderEncounter,
	type Encounter,
	type EncounterEnd,
	forceEncounter,
	landRaiderImpacts,
	RAIDER_CONTACT_RADIUS_KM,
	scheduleEncounter,
	stepEncounter,
} from "./encounter";
import {
	cruiseSpeedShare,
	type FlightSoundState,
	flightSound,
	flightSoundArms,
	QUIET_FLIGHT,
} from "./flight-sound";
import { bootHull, deliverHull } from "./flown-hull";
import type {
	FrameAttribution,
	FrameAttributionMode,
	FrameAttributionSnapshot,
} from "./frame-attribution";
import {
	GALAXY_RADIUS_LY,
	GOVERNMENT_NAMES,
	generateGalaxy,
	type SystemRecord,
	startSystem,
	stream,
} from "./galaxy";
// The plane a system's bodies orbit near, and the plane the horizon line is
// rolled against, in one declaration (#430). Authored in `galaxy-frame.ts` because
// that module's whole subject is the relation between this plane and the
// cluster's; the roll below is its consumer, and the one in `hud.ts` reads the
// vector handed to it.
import { SYSTEM_PLANE_NORMAL, systemCoreBearing } from "./galaxy-frame";
import { type Course, courseProgress, setCourse } from "./galaxy-route";
// The pad, normalised. What any of it *means* is `pollPad` and the panel
// routing below, and nowhere else — that module was copied in from seekolous
// and must not learn what a station is.
import { GamepadSource, type PadButtonName, type PadFrame } from "./gamepad";
import {
	angleBetween,
	clampToCone,
	GIMBAL_CONE_RAD,
	stepGimbal,
} from "./gimbal";
import {
	drawGlassNotice,
	drawStruckRim,
	fromGlassPorts,
	GLASS_NOTICE_ROW,
	SHOT_SOUND_GAP_S,
	STRUCK_FLASH_S,
	stepGunFeedback,
	TRACER_AIM,
	TRACER_HOLD_S,
} from "./gun-feedback";
import { clearOnFocusLoss, clearOnMetaRelease, HeldKeys } from "./held-keys";
import {
	angleOffNose,
	directionTo,
	duration,
	edgeOf,
	horizonRoll,
	type MarkerLabelBounds,
	MarkerLabelDeclutter,
	ndcToPx,
	prograde,
	projectDirection,
} from "./hud";
import {
	HULL_IDS,
	HULL_SPECS,
	type HullCutter,
	type HullEnvelope,
	type HullId,
	purchasableHullNamed,
	seatSeesHull,
} from "./hull";
import { hullAlarmText, stepHullAlarm } from "./hull-alarm";
import { type HullReach, hullReachFrom } from "./hull-reach";
import {
	beginCharge,
	cancelCharge,
	charging,
	idleCharge,
	JUMP_CHARGE_S,
	type JumpCharge,
	planJump,
	stepCharge,
} from "./hyperspace";
import {
	buildHaulerPlans,
	type HaulerPlan,
	inboundCandidates,
	routeVoyages,
	trafficIdentityRecord,
} from "./inter-system-traffic";
import { keyDispatch } from "./key-dispatch";
import {
	anyOf,
	boundNames,
	cruisePrompt,
	dialKeys,
	ejectPrompt,
	flightControls,
	jumpPrompt,
	type OwnKey,
	onKeyboard,
	spoken,
	targetPrompt,
} from "./key-names";
import type { KillExplosion } from "./kill-explosion";
import {
	buildKillExplosions,
	type KillExplosions,
} from "./kill-explosion-mesh";
import { gateRefusal } from "./ladder";
import { PLAYER_LASER_RANGE_KM } from "./laser";
import {
	cancelHeldLaunch,
	heldLaunchStep,
	type LaunchHold,
	type PlayerLaneRequest,
	pressLaunch,
} from "./launch-hold";
import { LAYOUT_LABELS, layoutChoiceNote } from "./layout-choice";
import {
	collisionNotices,
	type LayoutNotice,
	retiredBySave,
} from "./layout-notice";
import {
	assaultCharged,
	chargeOffence,
	dockingRefusedByLaw,
	heatAt,
	legalStandingAt,
	type Offence,
	type OffenceFacts,
	settleIncident,
} from "./legal";
import {
	EXPOSURE,
	equirectEnvironment,
	gasParamsFrom,
	hemisphereIntensityFor,
	LIGHT_RIG,
	type SkyBakeParams,
} from "./light-rig";
import {
	type LeftTab,
	LiveCockpit,
	type LiveCockpitState,
	type RightTab,
	type SweepPanel,
} from "./live-cockpit";
import {
	derelictReadings,
	derelictRegion,
	identifyRangeKm,
	liveDerelicts,
	wreckContact,
} from "./long-range-scanner";
import { Music } from "./music";
import { MusicConductor, type MusicFacts } from "./music-conductor";
import { danubeVariants } from "./music-danube-variants";
import { type MusicState, musicArms } from "./music-director";
import type { MusicFirst } from "./music-firsts";
import {
	NEURAL_ROLE,
	NeuralVoice,
	neuralWanted,
	speakerVoice,
} from "./neural-voice";
import { NpcPlumes } from "./npc-plumes";
import {
	CLOSED_GATES,
	enclosureRad,
	type FieldGateInput,
	OCCLUSION,
	type OcclusionGates,
	rockShadowOnly,
	SHADOW_MAP_TEXELS,
	type ShadowSubject,
	shadowBox,
	shadowFit,
	stepOcclusionGates,
} from "./occlusion";
import {
	hideNonOccluders,
	markOcclusion,
	restoreVisibility,
	subjectOf,
} from "./occlusion-mesh";
import {
	OPENING,
	OPENING_SHOTS,
	type OpeningKind,
	type OpeningOutcome,
	OpeningRun,
	type OpeningShot,
	type OpeningSim,
	openingAtBoot,
	openingCaption,
	openingOwedOnLoad,
	openingStepS,
	type PilotAction,
	type PilotFacts,
} from "./opening";
import {
	anchorShot,
	eased,
	type ShotAnchor,
	type ShotCamera,
	type ShotScene,
	shotCamera,
} from "./opening-camera";
import {
	mountOpeningOverlay,
	type OpeningOverlayHandle,
} from "./opening-overlay";
import {
	composerTarget,
	grantedSamples,
	SeeliteOutputPass,
	setComposerSamples,
	VIGNETTE_MAX,
} from "./output-stage";
import {
	contextFliesShip,
	mouseFireHeld,
	type PadContext,
	type PadIntents,
	padEjectDown,
	padEjectHeld,
	padFireHeld,
	padFlightAxes,
	padIntents,
	pointerLockMove,
} from "./pad-bindings";
import type { PerfPanelHandle } from "./perf-panel";
import {
	heldVents,
	leverMoves,
	pilotDemand,
	pilotHands,
	STRAFE_COMMANDS,
} from "./pilot-demand";
import {
	bountyTargetOf,
	RELAY_HIT_RADIUS_KM,
	RELAY_IDENTIFY_RANGE_KM,
	RELAY_INTEGRITY,
	RELAY_NAME,
	type RelaySignal,
	relayActive,
	relayDestruction,
	relayDetection,
	relayFrameHolds,
	relayIdentified,
	relayInSights,
	relayLog,
	relayPosition,
	relayScannerFitted,
	relaySignal,
	relayVelocity,
} from "./pirate-relay";
import type { SurfaceClass } from "./planet-appearance";
import { PlanetHalfResolution, useHalfResolution } from "./planet-half-res";
import {
	RELIEF_PATHS,
	type ReliefPath,
	reliefPathsFor,
} from "./planet-shaders";
import {
	type BodyVisual,
	buildBodyVisual,
	surfaceSphere,
} from "./planet-surface";
import { parentDiskLight } from "./planetshine";
import {
	couplePxS,
	type Flick,
	FlickMeter,
	pointerImpulse,
	requestLock,
} from "./pointer";
import type { PostcardPanelHandle } from "./postcard-panel";
import { punchArm } from "./punch-sound";
import {
	formatRaiderLogLine,
	type LogEntry,
	newestFirst,
	type RaiderLogLine,
	raiderLog,
} from "./raider-log";
import {
	type EncounterBearing,
	RAIDER_HULL_ID,
	type RouteDetection,
} from "./raider-slots";
import {
	CANISTER_RADIUS_KM,
	CANISTER_SCOOP_CHARGE_E,
	CARGO_CONTACT_COLOUR,
	CARGO_CONTACT_CSS,
	driftCanister,
	dropCanisters,
	dropManifestCanisters,
	raiderDestruction,
	scoopAttempt,
	stepCanisters,
} from "./raider-wreck";
import { RefineryDesk } from "./refinery-desk";
import type { RelayCue } from "./relay-cue";
import {
	answerHit,
	type DefenderWatches,
	tenderVisitInstance,
} from "./relay-defender";
import { buildRelayMesh } from "./relay-mesh";
import {
	RELAY_LOCAL_CARRIER_ID,
	RELAY_TENDER_HULL_ID,
	type RelayPlan,
	relayPlan,
	relaySlot,
	relayTenderSlot,
} from "./relay-slot";
import {
	RELAY_TENDER_HIT_RADIUS_KM,
	RELAY_TENDER_NAME,
	tenderEntry,
	tenderInSights,
	tenderKill,
	tenderLog,
	tenderOffset,
	tenderPresentSince,
} from "./relay-tender";
import {
	BAKE_FACE_SIZES,
	bakeFacePxFor,
	focalPx,
	PLANET_RELIEF_PATHS,
	projectedRadiusPx,
	type SurfacePath,
	surfacePathFor,
} from "./relief-bands";
import { sceneRenderEligible } from "./render-eligibility";
import { salvageBoardKey, salvageTargetsOf } from "./salvage-jobs";
import { cueReading, type WreckCue } from "./scanner-view";
import { COCKPIT_FOV_DEG, SettingsStore, VOLUME_KEY } from "./settings";
import type { SettingsPanelHandle } from "./settings-panel";
import {
	applyDamage,
	type ConditionPrint,
	fullCondition,
	HEAT_LOCK,
	headOnPool,
	isAlive,
	printHullPercent,
	refitCondition,
	type ShieldSide,
	type ShipCondition,
	sideStruck,
	stepCondition,
	stepHullTemperature,
} from "./ship-condition";
import {
	AFTER_BOOT_HULL_IDS,
	advanceAuthoredHabitat,
	buildShipMesh,
	type FleetSlot,
	fleetLayout,
	HULL_REACH_KM,
	HULL_VARIANTS,
	isShipLight,
	measureMuzzles,
	rebuildAuthoredStandIn,
	shipMuzzlesKm,
	updateShipVisuals,
} from "./ship-mesh";
import { applyHullQuality, hullFinishId } from "./ship-surface";
import {
	type Angular,
	ASSIST_CAP_KMS,
	type AvoidSphere,
	advanceWorldClock,
	avoidanceSolids,
	type Body,
	bodyAccelerationBound,
	bodyVelocity,
	canResetWorldToStart,
	crossedPlane,
	type FleetShip,
	type FleetStep,
	type FlightPerformance,
	type FrameMotion,
	flightPerformance,
	type HullControl,
	type HullHands,
	type HullStep,
	jumpWorldTo,
	type LinearDemand,
	makeSystem,
	makeWorld,
	makeWorldAtSystem,
	markShipPlaced,
	PLAYER_SHIP_ID,
	type PlaneWatch,
	projectedMayMeet,
	resetWorldToStart,
	restoreWorld,
	type System,
	speedDemand,
	stationApertureFrame,
	stationHostIdOf,
	stationOf,
	stationPose,
	stepFleet,
	stepHull,
	stepWorld,
	thrustShares,
	type VentLevels,
	type World,
	type WorldPlane,
	worldStarts,
} from "./sim";
import { SPIN_RPM_RANGE, STATION_BERTHS_OPEN } from "./station";
import type { StationInterior } from "./station-interior";
import {
	buildStationMesh,
	type StationMesh,
	setStationDetail,
	stationVisualSnapshot,
	updateStationVisuals,
	warmStationMaps,
} from "./station-mesh";
import { CORIOLIS_PLANETSHINE_GAIN } from "./station-planetshine";
import {
	projectParkedTrafficActor,
	projectSystemTrafficAuthority,
	type SystemTrafficProjection,
	type TrafficArbitrationEvent,
	type TrafficBerthCache,
	type TrafficCruiseCache,
	type TrafficLanePointArrivalCache,
	trafficCollides,
} from "./station-route";
import {
	compareStationTurns,
	type LaneRefusal,
	type LaneRequest,
	materializeTrafficContact,
	parkedTrafficProjection,
	playerLaneRefusal,
	playerLaneWait,
	TRAFFIC_DEMATERIALIZE_KM,
	TRAFFIC_MATERIALIZE_KM,
	TRAFFIC_STATION_EXCLUSION_KM,
	type TrafficActor,
	type TrafficProjection,
	trafficScheduleAt,
} from "./station-traffic";
import {
	AUTHORED_FIXTURE_NAMES,
	isAuthoredStation,
	SPEC_FIXTURE_NAMES,
	stationFinishId,
} from "./station-visuals";
import { stationWaltz, WALTZ_VERSIONS } from "./station-waltz";
import { generateContents, type Station, type SystemContents } from "./system";
import {
	beginSweep,
	replaceSystemReadings,
	type SweepCharge,
	type SweepReading,
	stepSweep,
	sweepRefusal,
	sweepRemainingS,
	sweepSources,
} from "./system-sweep";
import {
	SWEEP_IDLE,
	SWEEP_INTERRUPTED,
	sweepCompletion,
	sweepPanel,
} from "./system-sweep-view";
import { PROMPT_FILL, PROMPT_FONT, TextRaster } from "./text-raster";
import {
	type Engagement,
	engage,
	fliesItsRoute,
	flownVoyageOrdinal,
	flyingTrafficActors,
	impactCauseOf,
	impactOutcome,
	parkedHomeTrafficActors,
	provoke,
	stepEngagement,
	strikeClock,
	trafficDiversion,
	trafficImpactTransitions,
	trafficInSights,
	trafficKillTransitions,
	trafficPresence,
} from "./traffic-engagement";
import {
	presentedTrafficAttitude,
	presentedTrafficPos,
	presentedTrafficStep,
	type TrafficSweptEnd,
} from "./traffic-presentation";
import {
	cueAlpha,
	quietCue,
	type SaturationCue,
	stepSaturationCue,
	withAlpha,
} from "./vent-cue";
import { buildVentPlumes, type VentPlumes } from "./vent-plumes";
import { deleteVoiceData } from "./voice-store";
import { SILENT_WEAPONS, weaponSound, weaponSoundArms } from "./weapon-sound";
import {
	abortWitchspace,
	arriveWitchspace,
	beginWitchspace,
	entryWitchspace,
	idleWitchspace,
	jumpedWitchspace,
	stepWitchspace,
	WITCHSPACE,
	type WitchspaceState,
	witchspaceAtPhase,
	witchspaceControlHeld,
	witchspaceCues,
	witchspaceHushesBed,
	witchspaceLook,
	witchspacePhase,
	witchspaceSkyZoom,
} from "./witchspace";
import {
	CROSSING as CROSSING_TIMELINE,
	npcRiftLook,
	npcRiftVisible,
} from "./witchspace-crossing";
import { WitchspacePass } from "./witchspace-pass";
import { witchspaceSoundArms } from "./witchspace-sound";
import { materializeDerelict } from "./world-state";

setRockShapeSource(getRockHeightfields);
Promise.resolve()
	.then(() => {
		const rockThread = rockPiecesThread();
		return prebuildRockPieces(rockThread.build).finally(rockThread.close);
	})
	.catch((e) =>
		console.warn("rock pieces: off-thread build failed, built on first use", e),
	);

const CHASE_FOV_DEG = 60;

/**
 * The keys that are only ever half of a press, for the capture modal.
 *
 * `KeyboardEvent.key` as it arrives, not lowercased: these are the spellings
 * the platform uses. A modifier reaches the capture as a keydown of its own —
 * `Shift` is the first half of `Shift+/`, which is how the `Controls` tab is
 * opened — and binding a control to it would make every chord that uses it
 * fire the control first.
 */
const MODIFIER_KEYS: ReadonlySet<string> = new Set([
	"Shift",
	"Control",
	"Alt",
	"Meta",
	"AltGraph",
	"CapsLock",
]);

import {
	type BeamStroke,
	type FramePoint,
	raiderBeamStroke,
	tracerStrokes,
} from "./beam-glass";
import { BeamLayer } from "./beam-layer";
import { type BootMode, bootMode } from "./boot-mode";
import { querySystem } from "./boot-system";
import {
	type CarrierKey,
	carrierKey,
	compareCarrierKeys,
	localCarrierIdOfKey,
	systemIndexOfKey,
} from "./carrier-key";
import {
	attachCommander,
	CommanderSwitch,
	firstDayAtBoot,
	flushFault,
	GameGate,
	messageOf,
	overlayBeforeModels,
	pendingFor,
	permadeathAtAttach,
	planBoot,
	queuedContinueRefusal,
	randomSeed,
	withLockFault,
	withRestoreFault,
	writeFault,
} from "./commander-flow";
import {
	COMMANDER_KEY,
	type CommanderOverlayHandle,
	mountCommanderOverlay,
} from "./commander-overlay";
import { compileWhenReady } from "./compile-when-ready";
import {
	type DeathFrameOutcome,
	deathFrame,
	leaveDeathFrame,
} from "./death-frame";
import { deathFrameSessionStore, deathFrameView } from "./death-frame-view";
import { DeathPresentation, lostShipCamera } from "./death-presentation";
import type { DeathSequence } from "./death-sequence";
import { readDeficit } from "./deficits";
import {
	type FirstDayChoice,
	type FirstDayFacts,
	type FirstDayKeys,
	type FirstDayStepId,
	type FirstDayTarget,
	firstDayConsoleLine,
	firstDayEjectLine,
	firstDayLogsStep,
	firstDayPrompt,
	firstDayStep,
	firstDayText,
} from "./first-day";
import type { GalaxyChart } from "./galaxy-map";
import { disposeSubtree } from "./gpu-teardown";
import { type HoldBids, holdSummary, pilotGoods } from "./hold";
import {
	type AdoptCause,
	type Adopted,
	adoptEffects,
	applyHoldEvent,
	type Holdings,
	type HoldOutcome,
	type HoldSignals,
	handOverEnvelope,
} from "./holdings";
import {
	bindJobs,
	deliveryCandidates,
	type JobOffer,
	LOCAL_RUN_ROW_ID,
	NO_EXCLUDED_STATION,
} from "./jobs";
import { NO_KNOWLEDGE } from "./knowledge-labels";
import {
	emptyLadderRecord,
	emptyPending,
	LADDERS,
	type LadderRecord,
	ladderAfterPlay,
	type PendingCredit,
	type Rungs,
	reconcileBasis,
	rungsOf,
	seededLadderRecord,
	TOP_RUNG,
} from "./ladder";
import { type LadderView, ladderInputKey, ladderView } from "./ladder-view";
import {
	CRUISE_LIGHT,
	cruiseBeta,
	easeBeta,
	LIGHT_SHIFT_GLSL,
} from "./light-shift";
import type { FirstDayPanel } from "./live-cockpit";
import { ESCAPE_POD, marketEpoch, marketStationOf } from "./market";
import { exposeMarketLaw } from "./market-probe-hook";
import {
	loadingPanel,
	loadRelay,
	loadRequiredModels,
	nextPaint,
} from "./model-load-view";
import {
	decodePostcard,
	isPostcardFragment,
	type PostcardMode,
	type PostcardPose,
	type PostcardRecipe,
	type PostcardScene,
} from "./postcard";
import { emptyRequests, isRunning, settledAt } from "./requests";
import type { RequestsView } from "./requests-view";
import {
	type HintedRungs,
	markSteps,
	pendingHints,
	pendingHintText,
	type RungMarks,
	type RungNotice,
	rungNotice,
	viewMarks,
} from "./rung-up";
import {
	hasHeldSaveFault,
	heldSaveFault,
	mountSaveBadge,
	type SaveBadgeHandle,
} from "./save-badge";
import {
	type CommanderRecord,
	newCommanderRecord,
	type SaveEnvelope,
	serializeSave,
} from "./save-envelope";
import {
	CommanderCatalog,
	DEFAULT_SLOT,
	type FlushReason,
	indexedDbSaveBackend,
	SAVE_BLOCKED_MESSAGE,
	SAVE_CLOSED_MESSAGE,
	SAVE_DB_NAME,
	SAVE_DB_VERSION,
	SAVE_DEBOUNCE_MS,
	SAVE_POINTER_STORE_NAME,
	SAVE_RETRY_LIMIT,
	SAVE_STORE_NAME,
	SaveStore,
	webSlotLocks,
} from "./save-store";
import {
	type ConsoleInput,
	commanderHold,
	commanderOreBay,
	flownMassT,
	newCommander,
	recoveredModule,
	type StationAction,
	shipyardScreen,
	transactAtStation,
} from "./station-commerce";
import {
	marketDisplayChanged,
	refusalSentence,
	type StationConsoleTab,
	stationEquipmentScreen,
	stationMarketScreen,
	stationServiceStatus,
} from "./station-console";
// One path to `./units`, deliberately. Keeping a namespace import beside a named
// one would let this file reach `FAR_SCALE` and `units.FAR_SCALE` as separate
// spellings of the same constant — the two-public-paths pattern this branch
// removed from `sim.ts` and pinned with a source-scan test.
import * as units from "./units";
import {
	add,
	dot,
	length,
	normalizeOr,
	scale,
	sub,
	type Vec3,
	v3,
} from "./vec3";
import { type WarpField, warpField } from "./warp";
import {
	advanceTo,
	type EffectiveCarrier,
	effectiveCarrier,
	haulerAvailability,
	newWorld as newPersistentWorld,
	type OperationalCondition,
	observe,
	observeDocking,
	observeScan,
	observeSystemRelay,
	type Provenance,
	readKnowledge,
	reserveMissingShipment,
	type ShipmentLossGuard,
	setDepositRow,
	shortageDueAtS,
	shortagePending,
	stationServices,
	type TransitionEvent,
	visit,
	type WorldState,
} from "./world-state";

/** #408 D1: where a guided start asks for clearance — outside the docking
 *  computer's standoff on the aperture axis, the placement `__parkInBerth`
 *  flies from. Kilometres beyond the aperture plane. */
const FIRST_DAY_STANDOFF_KM = 4.5;
/** A bound on the guided start's run-in, in 1/60 s sim steps: 160 s of game
 *  time, about twice the 76.9 s it took when measured. The steps are
 *  synchronous at boot, so a stalled approach holds the page for the whole
 *  bound before the day falls back to an in-flight start (sage, #528 round 1
 *  — this was ten minutes). */
const FIRST_DAY_DOCK_STEPS = 60 * 160;

/** Station control's lines the Communications log keeps (#408). Three, not the
 *  hails' twelve: the log shows six, and a first day logs five steps, which
 *  pushed every raider and hail line off the console in the first capture. */
const FIRST_DAY_LOG_KEEP = 3;

/** Where the first day's flight controls sit, as a fraction of the frame's
 *  height from the top: the top of the glass, which carries nothing else. */
const FIRST_DAY_CONTROLS_TOP = 0.09;
/** Dimmer than the prompt's amber: a reference to glance at, not a step. */
const FIRST_DAY_CONTROLS_FILL = "rgba(255, 214, 120, 0.62)";

/** How many hails the session keeps. The console shows six; the store holds two
 *  screens, and no more, however long the trigger is held. */
const HAIL_LOG_KEEP = 12;

/** How many charges the session keeps, on the same reasoning as the hails' —
 *  the console shows six and the store holds two screens — and its own figure
 *  rather than an alias of theirs (sage rounds 2 and 3 on #457). The two
 *  stores are separate and the two bounds answer separate questions; writing
 *  this as `HAIL_LOG_KEEP` moved it whenever that moved, which is the coupling
 *  a second name was supposed to remove and did not. */
const CHARGE_LOG_KEEP = 12;

/**
 * Cube faces drawn per frame, across every bake in flight (#208).
 *
 * One. A face is a full-screen evaluation of the class shader — the thing #248
 * measured at 43.5 ms filling a 1440x900 frame at device scale 2 — and twelve
 * of them per body. At one a frame a fourteen-body system finishes in 168
 * frames, under three seconds at 60 Hz, and no single frame carries more than
 * one extra draw. Raising it trades that stall against a hitch, and the node's
 * "do not let a bake block the first frame after a jump" is which way the trade
 * goes.
 */
const BAKE_FACES_PER_FRAME = 1;

/**
 * The most bake faces a postcard capture draws before it copies (#406): the
 * fourteen-body worst case above is 168, and this leaves room over it. A
 * bound, so a bake that never empties its queue costs a card with that body
 * procedural — said in the console — rather than a hung page.
 */
const POSTCARD_SETTLE_FACES = 256;

/** Scratch vector for aiming a station's aperture, allocated once: the render
 *  loop runs per body per frame, and a `Vector3` built there is garbage by the
 *  time it is read — the same trade `vec3.ts` names for `Vec3`. */
/** Scratch for the per-body sun direction. One vector reused every frame for
 *  every body: the uniform copies out of it immediately, and allocating one per
 *  body per frame is garbage inside the hottest loop in the renderer. */
const SUN_DIR = new THREE.Vector3();

/** Where the star is when a system somehow has none. Only the sun direction
 *  reads it, and only to avoid a NaN. */
const ORIGIN = v3(0, 0, 0);

const STATION_AXIS = new THREE.Vector3();

/** The camera's unit direction to the star — still aimed per-frame for the
 *  direct sun and hemisphere lights. The per-frame environment rotation is
 *  retired by node #433: the bake is in the world frame now. */
const STAR_DIR = new THREE.Vector3();
/** Local +Z, which `station-mesh.ts` builds every station's aperture axis
 *  along — the vector a station's mesh is rotated *from* when it is aimed. */
/** Scratch for the aperture basis a station is aimed with — allocated once,
 *  like `STATION_AXIS`, because this runs per station per frame. */
const STATION_ACROSS = new THREE.Vector3();
const STATION_UP = new THREE.Vector3();
const STATION_BASIS = new THREE.Matrix4();
const HEAD_AXIS = new THREE.Vector3(0, 1, 0);

const {
	APPROACH_FAR_UNITS,
	APPROACH_NEAR_UNITS,
	range,
	BACKDROP_RADIUS,
	C_KMS,
	MAX_DT,
	FAR_FAR_UNITS,
	FAR_NEAR_UNITS,
	NEAR_FAR_KM,
	NEAR_NEAR_KM,
	isMassive,
	layerFor,
	massiveLayerFor,
	scaleFor,
} = units;

/**
 * The raw `?hull=` value, read once at load (#554, #557).
 *
 * **A fresh-game development affordance, not a way to change a saved ship.**
 * #26's D5 says a freighter is sluggish and an interceptor is sharp, and a
 * probe cannot fail on *this feels wrong*, so the query lets a person fly any
 * purchasable hull on a new game. A loaded Commander flies its saved hull and
 * the query is reported and ignored — `bootHull` in `flown-hull.ts` owns
 * that rule, and the flown hull is `Game` state that follows the commander
 * from then on (#583 D2), so a shipyard can change it mid-session.
 */
const ASKED_HULL = new URLSearchParams(window.location.search).get("hull");
const isDeckFinish = (material: THREE.MeshStandardMaterial) =>
	material.userData.deckFinish === true;

/**
 * `?raider` puts a raider on every cruise leg, five seconds in (#324), and
 * `?raider=off` (or `0`, or `false`) puts one on none — and calls no
 * defender to the relay (#515), for the same reason: a script that shoots the
 * relay about something else should not have a raider shooting back.
 *
 * Both are affordances of `?hull=`'s kind. The leg law is a chance, and a pilot
 * judging the contest should not have to fly legs until one comes; the bearing
 * cycles through behind, alongside and ahead by leg. And a probe or a capture
 * that cruises for another reason — an arrival, a detour, a traversal — should
 * not have its leg ended by an interdiction it is not about, which the raised
 * leg chance (`RAIDER_LEG_CHANCE`, combat-model §3) made likely. Neither gates
 * `forceRaider`. With neither, the leg law runs as a player meets it.
 */
const RAIDER_PARAM = new URLSearchParams(window.location.search).get("raider");

const COCKPIT_SEEN_PARTS = new Map(
	COCKPIT_OCCLUSION.flatMap((row) =>
		row.poses.map((pose) => [pose.seen, new Set(pose.seen)] as const),
	),
);
const SPARK_RATE_PER_S = 70;
const SPARK_KMS = 0.12;
const SPARK_LIFE_S = 0.6;
const SPARK_TRAIL_S = 0.05;
const HEAT_GLOW_S = 4;
const FRAGMENT_CSS: Readonly<Record<OreFamily, string>> = {
	silicate: "rgba(214, 196, 160, .95)",
	metallic: "rgba(150, 190, 230, .95)",
	gold: "rgba(255, 214, 80, .95)",
	platinum: "rgba(240, 240, 250, .95)",
	gem: "rgba(240, 110, 220, .95)",
};

/**
 * The flight sound's arms (#544), from `?flightsound=`: comma-separated
 * tokens, or `legacy` for the throttle-driven bed before #544.
 * `flight-sound.ts` lists them. A prototype's open questions, flown by ear.
 */
const FLIGHT_SOUND = flightSoundArms(
	new URLSearchParams(window.location.search).get("flightsound"),
);
if (FLIGHT_SOUND.unknown.length)
	console.warn(
		`?flightsound: unknown ${FLIGHT_SOUND.unknown.join(", ")}; flying the defaults for those`,
	);
/**
 * The consoles' sound arms (#546), from `?consolesound=`: comma-separated
 * tokens, or `legacy` for the silent consoles before #546.
 * `console-sound.ts` lists them.
 */
const CONSOLE_SOUND = consoleSoundArms(
	new URLSearchParams(window.location.search).get("consolesound"),
);
if (CONSOLE_SOUND.unknown.length)
	console.warn(
		`?consolesound: unknown ${CONSOLE_SOUND.unknown.join(", ")}; playing the defaults for those`,
	);
/**
 * Weapons and damage by ear (#545), from `?weaponsound=`: comma-separated
 * tokens, or `legacy` for the zap and the silent hits before #545.
 * `weapon-sound.ts` lists them.
 */
const WEAPON_SOUND = weaponSoundArms(
	new URLSearchParams(window.location.search).get("weaponsound"),
);
if (WEAPON_SOUND.unknown.length)
	console.warn(
		`?weaponsound: unknown ${WEAPON_SOUND.unknown.join(", ")}; playing the defaults for those`,
	);
/**
 * A jump by ear after the cut (#534), from `?witchsound=`: comma-separated
 * tokens. `witchspace-sound.ts` lists them.
 */
const WITCH_SOUND = witchspaceSoundArms(
	new URLSearchParams(window.location.search).get("witchsound"),
);
if (WITCH_SOUND.unknown.length)
	console.warn(
		`?witchsound: unknown ${WITCH_SOUND.unknown.join(", ")}; playing the defaults for those`,
	);
/**
 * Weight in the effects by ear (#577), from `?punch=`: `heavy` or `thin`,
 * the one-shots before #577. `punch-sound.ts` lists them.
 */
const PUNCH_SOUND = punchArm(
	new URLSearchParams(window.location.search).get("punch"),
);
if (PUNCH_SOUND.unknown.length)
	console.warn(
		`?punch: unknown ${PUNCH_SOUND.unknown.join(", ")}; playing ${PUNCH_SOUND.arm}`,
	);
/**
 * The adaptive music's arms (#548), from `?music=`: `off`, a level name to
 * hold the music there, and `lowhull-always`. `music-director.ts` lists
 * them. A prototype's open questions, heard by ear.
 */
const MUSIC_ARMS = musicArms(
	new URLSearchParams(window.location.search).get("music"),
);
if (MUSIC_ARMS.unknown.length)
	console.warn(
		`?music: unknown ${MUSIC_ARMS.unknown.join(", ")}; playing the defaults for those`,
	);
/**
 * Which voices speak (#600), from `?voices=`: `off`, `nocomms` or
 * `nomusic`. Approach control and hails on the console bus; the numbers
 * station in the Berlin bed's calm on the music bus.
 */
const VOICE_ARMS = voiceArms(
	new URLSearchParams(window.location.search).get("voices"),
	import.meta.env?.DEV === true,
);
/** The director's arms: `?music=`'s, with `?voices=`'s say on the numbers. */
const DIRECTOR_ARMS = { ...MUSIC_ARMS.arms, voice: VOICE_ARMS.music };
const WALTZ_PARAM = new URLSearchParams(window.location.search).get("waltz");
const WALTZ_OVERRIDE =
	WALTZ_PARAM !== null && WALTZ_VERSIONS.includes(WALTZ_PARAM)
		? WALTZ_PARAM
		: null;
if (WALTZ_PARAM !== null && WALTZ_OVERRIDE === null)
	console.warn(
		`?waltz: unknown ${WALTZ_PARAM}; playing each station's own version`,
	);
const RAIDERS_OFF =
	RAIDER_PARAM !== null && ["off", "0", "false"].includes(RAIDER_PARAM);
const RAIDER_PLAYTEST = RAIDER_PARAM !== null && !RAIDERS_OFF;

interface GunTarget {
	readonly condition:
		| (ConditionPrint & { readonly sinceStruckS: number | null })
		| null;
	inSights(origin: Vec3, aim: Vec3, pos: Vec3): boolean;
}

/** What one frame read of the relay (#43), for the renderer and the glass. */
interface RelayView {
	key: CarrierKey;
	pos: Vec3;
	vel: Vec3;
	condition: OperationalCondition;
	identified: boolean;
	signal: RelaySignal | null;
	/** The watched station's display name. */
	watched: string;
}
const PLAYTEST_BEARINGS: readonly EncounterBearing[] = [
	"behind",
	"alongside",
	"ahead",
];

/** What the cockpit says when an encounter ends. `null` for an end the pilot
 *  never saw. */
const ENCOUNTER_END_NOTICE: Record<
	EncounterEnd,
	((name: string) => string) | null
> = {
	missed: null,
	lost: null,
	broken: (name) => `broke ${name}'s lock`,
	escaped: (name) => `escaped ${name}`,
	fled: (name) => `${name} fled`,
	destroyed: (name) => `${name} destroyed`,
};

/** Shared empty fallback for stations with no player or Traffic berth reservations. */
const EMPTY_BERTHS: ReadonlySet<string> = new Set<string>();

/** The route phases in which a Carrier is at a berth and not moving — the set
 *  `probe-traffic-continuity.mjs` asserts a berth cannot change across. */
const SETTLED_PHASES: readonly string[] = [
	"parked-home",
	"docked-away",
	"launch-queued",
];

/**
 * How fast the chase camera swings round the hull while a key is held.
 *
 * A full circle in a little over five seconds. Faster and the hull's far side
 * arrives before the eye has read the near one; slower and checking what is off
 * the port quarter costs more attention than the look is worth.
 */
const CHASE_ORBIT_RATE = 1.2;

const NOTHING_KNOWN: SpeakerFacts = {
	own: {},
	record: {},
	reports: [],
	found: new Set(),
};

/**
 * The controls that still answer in Photo mode (node #691): leaving it, the
 * recentre, the Postcard screen and Settings. The world is paused, so every
 * other control would act on a frozen ship.
 */
const PHOTO_MODE_COMMANDS: ReadonlySet<CommandId> = new Set<CommandId>([
	"view.photo",
	"view.orbitCentre",
	"view.toggle",
	"system.postcard",
	"system.settings",
]);

/**
 * Fold an angle back into (-π, π].
 *
 * Local rather than in `units.ts` because that file is a leaf of the unit
 * scheme and `tests/headless.test.ts` asserts it imports nothing; a camera
 * convenience does not belong in the scheme the sim is measured in.
 */
function wrapAngle(radians: number) {
	const turn = Math.PI * 2;
	return ((((radians + Math.PI) % turn) + turn) % turn) - Math.PI;
}

/**
 * Keep a Photo-mode button's own activation keys off `window` (sage round 6
 * on node #691). Only the keydown is stopped: `onKey` would run it as a flight
 * binding and `preventDefault` it, which cancels the native click for both
 * `Enter` and `Space`. The keyup still reaches `onKey`, whose release route
 * clears a held key and prevents nothing.
 */
function photoButtonKey(e: KeyboardEvent) {
	if (e.key === "Enter" || e.key === " ") e.stopPropagation();
}

/**
 * Mouse sensitivity: radians of rotation per pixel of pointer movement.
 *
 * Relative deltas under pointer lock rather than an absolute virtual stick,
 * which is what "like E:D" means in practice for mouse: the pointer has no
 * position to return to, so the ship holds an attitude when the hand stops
 * rather than springing back to centre.
 */
/** The throttle bindings, named once. `step` moves the throttle on them and
 *  §7's cancel test asks whether the player is holding one; a rebind that
 *  reached only the first would move the throttle without cancelling the
 *  autopilot that is overwriting it. */
/**
 * How fast a fully-deflected stick drags the galaxy chart, pixels per second.
 *
 * In the pointer's own unit, because `Handle.orbit` takes a drag in pixels — so
 * the figure reads as "a full stick is this much mouse drag a second", which is
 * a thing that can be compared with one.
 */
const CHART_ORBIT_PX_PER_S = 420;
/** Ten seconds from idle to full inside the station zone, rather than one. */
const STATION_THROTTLE_RATE_SCALE = 0.1;

/**
 * The platform the Ctrl warning is asked about (#639): the client hint where
 * the browser has one, `navigator.platform` where it does not.
 */
const browserPlatform = (): string =>
	(navigator as Navigator & { userAgentData?: { platform?: string } })
		.userAgentData?.platform || navigator.platform;

/** `syncCabinMirrors`'s scratch, so a frame allocates nothing per light. */
const MIRROR_SCRATCH = new THREE.Vector3();
const MIRROR_LIGHT: CabinLightState = newCabinLightState();
const MIRROR_CARRIED: CabinLightState = newCabinLightState();
/** A layer no camera enables, so a light on it is never counted (#843). The
 *  light count is in every lit program's cache key, and a station's floods
 *  move between the layer scenes with its distance: counted where they stand,
 *  they recompiled every lit material of a scene they entered or left. */
const UNCOUNTED_LIGHT_LAYER = 31;
const FLOOD_SCRATCH = new THREE.Vector3();
const FLOOD_CAMERA = new THREE.Vector3();

/** Below this speed the prograde marker is hidden: the velocity is noise, and a
 *  marker chasing it would swing around a screen belonging to a ship that is
 *  effectively stationary. */
const PROGRADE_MIN_KMS = 0.02;

/** How far inside the viewport the selected target's sky arrow sits. */
const EDGE_MARGIN = 0.07;

/** The Core mark (`hud-and-scanner.md` §5.5, node #478): §4's cool tone for a
 *  stable reference, the attitude reference's hue at a brighter alpha because a
 *  point mark carries less ink than a line across the glass. */
const CORE_MARK_STROKE = "rgba(120, 190, 235, 0.5)";
/** The brackets' radius, in CSS pixels — under the unselected body bracket's 7. */
const CORE_MARK_RADIUS_PX = 6;
/** What the mark is labelled — the vocabulary's own word for the bearing. */
const CORE_MARK_LABEL = "CORE";
/** The declutter pass's key for the label; no body id is spelled like it. */
const CORE_MARK_LABEL_ID = "#core-bearing";

/** Where the overlay frame puts things, as the Core mark needs it: the frame's
 *  projection and label box, the labels already claimed, and the glass size. */
interface CoreMarkLayout {
	place: (dir: Vec3) => { x: number; y: number; on: boolean } | null;
	labelBounds: (x: number, y: number, text: string) => MarkerLabelBounds;
	/** Claimed this frame, in rank order; the Core label is admitted last. */
	occupied: MarkerLabelBounds[];
	w: number;
	h: number;
}

/**
 * §4's spool-up, seconds — reused here for the voluntary case.
 *
 * The spec introduces it for re-entry after an interdiction, deliberately
 * borrowing #6's hyperspace wind-up rather than inventing a second escape
 * mechanic. Applying it to every entry is this prototype's reading: the wind-up
 * is what makes engaging cruise a commitment rather than a reflex, and whether
 * three seconds is the right commitment is one of the things flying it answers.
 *
 * **Read from `hyperspace.ts` since #187, rather than declared.** It was a `3`
 * here because the thing §4 says it borrows from did not exist; it does now, so
 * the borrowing runs the direction the spec states it in and the two windows
 * cannot drift into the second mechanic §4 refuses. `probe-live-cockpit.mjs`
 * asserts the page still reports 3.
 */
const SPOOL_S = JUMP_CHARGE_S;

/**
 * The dials, and why they are lists rather than a slider.
 *
 * This node's whole question is which of the spec's derived numbers survive
 * being flown (§10). A judgement like "23 c or 20 c" is made by *comparing*,
 * and comparing means being able to step to the next value and back on the same
 * leg — not typing a number, and not restarting with a different query string.
 * Each list is centred on the spec's own figure so that "what the spec says" is
 * always one keypress from wherever the tuning has wandered.
 */
const V_MAX_DIAL_C = [5, 10, 15, 20, 23, 30, 50];
const EXPONENT_DIAL = [0.5, 0.6, 0.75, 0.9, 1.0];
const DROP_RADIUS_DIAL_KM = [20, 50, 100, 250, 1000];
/** §3's speed threshold — the dial between §2.3's arrive-for-you drop-out and
 *  §3's cut-the-throttle one. `cruise.ts` explains why both are implemented. */
const DROP_SPEED_DIAL_KMS = [2, 20, 200, 2000];
/** The approach clamp's two numbers, both of them findings rather than spec —
 *  see `cruise.ts`'s `vicinityKm`. */
const VICINITY_DIAL_KM = [2000, 5000, 10000, 25000, 50000];
const APPROACH_LEAD_DIAL_S = [1.5, 3, 5, 8];

/** The one dial whose list is not in the parameter's own unit: `v_max` is
 *  argued in multiples of c, and stored in km/s. */
const IN_C = {
	display: (kms: number) => kms / C_KMS,
	store: (c: number) => c * C_KMS,
};

/** How often the time-to-target estimate is recomputed, in sim seconds. Four a
 *  second — far faster than the readout's own resolution, and a sixteenth of
 *  the work. */
const ETA_INTERVAL_S = 0.25;

/**
 * The `cruise.ts` ray arithmetic a probe may call through `window.__seelite`.
 *
 * Not `geometry`: this repo uses that for drawn shape (`STATION_GEOMETRY`, a
 * `BufferGeometry`), and this is sim-space maths.
 *
 * Declared rather than inferred from the object literal, so adding one is an
 * edit to a named surface rather than an append. The admission test: a pure
 * function already exported from `cruise.ts` whose rule a probe would otherwise
 * restate. Anything that reads or writes game state does not belong here.
 */
/**
 * One station's docking geometry and the ship's pose in it, for one step.
 *
 * The pair rather than the pose alone: a crossing test needs both, they cost
 * the same orbital evaluation to produce, and computing the frame twice per
 * station per frame was measurable work for no answer that changed.
 */
/**
 * What `dockingSnapshot` hands a probe — declared rather than inferred.
 *
 * Flat rather than grouped into geometry/protocol/ship, deliberately: §9.2's
 * probes assert on *relationships across* those groups (a bounce that damaged
 * the ship and left it alive, a crossing refused for containment rather than
 * for an angle), and a grouped shape costs every read an extra hop for a
 * tidiness the consumer does not want. What the grouping was really asking for
 * is that the shape be *documented*, which a named interface does.
 */
interface DockingSnapshot {
	stationId: string;
	rangeKm: number;
	closingKms: number;
	frameBodyId: string | null;
	throttle: number;
	offAxisKm: number;
	axialKm: number;
	planeKm: number;
	apertureKind: "slot" | "pad";
	apertureWidthKm: number;
	apertureHeightKm: number;
	phaseRad: number;
	axis: Vec3;
	basis: { across: Vec3; up: Vec3 };
	reference: Vec3;
	spinRpm: number;
	clearance: Clearance;
	grantLive: boolean;
	hostile: boolean;
	computerEngaged: boolean;
	computerRefusal: "no-clearance" | "hostile" | "out-of-range" | null;
	dockedAt: string | null;
	/** §12.3's three exempt states, distinguishable from ordinary flight —
	 *  obligation 8's checkable half, and what #75 will read. */
	dockPhase: DockPhase;
	/** The berth this ship holds (§13.2), or `null` when it holds none. */
	berthId: string | null;
	/** The parked up-vector that berth gives, in world space — the direction
	 *  away from its surface (§13.3). `null` when no berth is held. A probe
	 *  aiming a free look needs the roll the sim parked the ship at, and
	 *  deriving one from `basis` would be a second spelling of it. */
	berthUp: { x: number; y: number; z: number } | null;
	/** Where that berth parks the ship, as an axial distance from the station's
	 *  centre — so a probe reads the bay's depth off the page instead of
	 *  restating a constant that would go falsely red when the module retunes
	 *  it. `null` when no berth is held. */
	berthAxialKm: number | null;
	/** E9's generated name for this station. */
	stationName: string;
	condition: ShipCondition;
	alive: boolean;
	/** The full head-on pool (`headOnPool`), which §2.1's bound is against. */
	poolMax: number;
	/** A full condition for the flown hull, for a probe that resets to it. */
	conditionFull: ShipCondition;
	lastEntry: EntryOutcome | null;
	/** The prompt line's docking notice (#597), whichever station it is about. */
	notice: DockingNotice | null;
}

interface DockingApproach {
	frame: ApertureFrame;
	pose: EntryPose;
}

interface ProbeRayMath {
	closestApproachKm: typeof closestApproachKm;
}

import {
	CockpitReadouts,
	cockpitCanvasFace,
	paintCockpitInstrument,
	routeCockpitSources,
} from "./cockpit-text";

interface Instrument {
	ctx: CanvasRenderingContext2D;
	texture: THREE.CanvasTexture;
	/** The last primary string painted, for browser verification against the
	 *  simulation record rather than OCR of a rescaled canvas. */
	primaryText: string;
	secondaryText: TextRaster;
}

/**
 * Where the flying glass ended and the physical cockpit began, as a fraction
 * of the frame height, for the procedural cabin. The authored cabin (#794)
 * reaches above it — its dash top on the centre line is at 0.600 as node #806
 * placed it — so what is clipped here can still draw on the dash; that is open
 * (`hud-and-scanner.md` §7.1).
 *
 * The docking director, the flight strip and the glass notices are anchored to
 * it. The laser tracer shared it until node #806, which drew the cockpit's
 * beams into the frame behind the cabin instead (`beam-glass.ts`). The
 * director shipped without a clip and drew its rings down over the dash
 * deck, the scanner well and both console housings, which is what a second copy
 * of this number would have let happen again.
 */
const GLASS_BOTTOM_FRACTION = 0.66;

/** No beam this frame (node #806's frame pass). */
const NO_BEAM_STROKES: readonly BeamStroke[] = [];

/**
 * The band §5's mode/throttle/assist/charge strip occupies, measured up from
 * the bottom of the glass.
 *
 * **One owner, because three things are anchored to it**: the strip's own
 * baseline, its type size, and the docking director's clearance line above it.
 * §3 says that line carries its reason, and it used to be offset by a literal
 * of its own while the strip placed itself at `glassBottomY - 9` with a fixed
 * 13 px font — so the comment claimed an ownership the code did not have, and
 * raising the type would have slid the strip under the line without touching
 * this number.
 */
const FLOOR_STRIP_HEIGHT_PX = 26;
/** The duel row's band, counted up from the strip as 1. */
const DUEL_BAND = 3;
/**
 * How many bands the floor stacks: §5.1's strip, §8.3's course row above it,
 * and #324's duel row above that. **It is the top band's number, not a count
 * kept beside it.** A band added above the duel row must become this value.
 *
 * **One height for both, because `floorFont` sizes every glyph on the floor
 * from `FLOOR_STRIP_HEIGHT_PX`.** A course band declared as its own number is a
 * box whose contents another number governs — raise the strip's type and the
 * row's glyphs climb above a `top` the record still reports as fixed, which is
 * the value a sampler reads. It was briefly an alias for exactly that reason,
 * which is worse than a count: an alias exists so the two *can* diverge, and
 * `floorBox` wrote the strip's height into every box regardless.
 *
 * **The course band is reserved whether or not a course is set.** The row is
 * absent with no course (#117 D2), but the prompt and §3's clearance line are
 * offset by it unconditionally — a line that jumps a row the moment the player
 * commits to a destination is a worse instrument than one sitting a row higher
 * always.
 */
const FLOOR_BANDS = DUEL_BAND;
/** The plate behind a docking notice (#597): dark enough that §4's red reads
 *  over a lit station face, and translucent so the slot stays visible. */
const PROMPT_PLATE_FILL = "rgba(4, 10, 18, 0.78)";
const PROMPT_PLATE_PAD_PX = 8;

/** A `PROMPT_FONT` line's own band, which both lines below occupy. */
const PROMPT_LINE_HEIGHT_PX = 18;
/**
 * How far the cruise/jump prompt clears the floor's topmost band.
 *
 * **A fixed gap, which is what every band it clears is.** The value it replaced
 * was a *fraction* — 0.04h against a glass bottom of 0.66h — so the old gap
 * above the strip was 4.4 px at the probe's 760 and 7.76 px at 844. Calling it
 * "exactly" the same thing was true of h = 900 alone.
 */
const PROMPT_ABOVE_FLOOR_PX = 10;
/**
 * How far §3's clearance line clears the same band — **a prompt line further,
 * because the two share the anchor now.**
 *
 * It was a bare 16 against a `h * 0.62` prompt, which at the probe's 760 left
 * 11.6 px between two 13 px lines. Anchoring the prompt to `floorTopY` closed
 * that to 6 and nothing measured it: the pair is drawn by two methods, each
 * writing a correct record of its own. This is the same collision the course
 * row had with the prompt, one surface further out, and it is stacked rather
 * than spaced by eye.
 */
const CLEARANCE_ABOVE_FLOOR_PX = PROMPT_ABOVE_FLOOR_PX + PROMPT_LINE_HEIGHT_PX;

/**
 * The top of the floor's band stack — above the strip and above §8.3's course
 * row — as a y on the overlay.
 *
 * **One owner, because this PR exists for the want of one.** The course band
 * was added and the prompt did not know about it, so the two drew on one
 * baseline; the clearance line was spared only because it already derived
 * itself from the strip's band. Three sites read this now, and a fourth band
 * is one edit rather than three.
 */
const floorTopY = (h: number) => floorBandTopY(h, FLOOR_BANDS);
/**
 * The top of band `band` of the floor, counting up from the strip as 1.
 *
 * **The duel row is reserved like the course row** (#324): the band is there
 * whether or not a fight is on, so the prompt and §3's clearance line sit a
 * band higher always rather than jumping when a raider appears — the rule the
 * course band's own comment gives, applied to the third band.
 */
const floorBandTopY = (h: number, band: number) =>
	h * GLASS_BOTTOM_FRACTION - FLOOR_STRIP_HEIGHT_PX * band;
/** The widest reading the line under a selected target's name can print, for the
 *  label's reservation. #395: the fit held the raider's reading because until
 *  then nothing else was ever selected and shot at, and a Traffic hull's figures
 *  are not the raider's. */
const TARGET_CONDITION_WIDEST = targetConditionWidest();
/** How far under the selected target's name its condition line sits.
 *  **Named because two places must agree on it and they are far apart:** the
 *  declutter reservation reads it, and the paint twenty lines later does, and a
 *  pair of matching literals that drift is a label reserving a rectangle it then
 *  paints somewhere else. */
/**
 * Where the line under a selected target's name starts, on the overlay.
 *
 * One constant for the reservation and the paint, which used to be `+20` in one
 * and `at.x + r + 6` in the other. They agreed because the radius on the only path
 * that draws this line is 14, and 14 + 6 is 20 — an agreement between two spellings
 * of a number in two places four hundred lines apart, which is the kind that outlives
 * the radius that made it true. The reservation would then be protecting a strip the
 * text is not in: decluttering would move a neighbour off empty glass and let it
 * land on the reading.
 */
const TARGET_CONDITION_DX = 20;
const TARGET_CONDITION_DY = 18;

/** §4's grammar, once. `cockpit.ts` decides which tone a reading earned; this
 *  is the only place a tone becomes a colour. */
const FLOOR_TONE_FILL: Record<FloorTone, string> = {
	passive: "rgba(150, 205, 240, 0.92)",
	action: "rgba(255, 196, 110, 0.95)",
	confirmed: "rgba(150, 255, 190, 0.95)",
	refused: "rgba(255, 110, 96, 0.97)",
};

/** How far past the tolerance ring the nose marker is allowed to sit before it
 *  stops moving. Beyond this the error is off-scale and the marker says so. */
const MARKER_MAX_FRACTION = 1.3;

/** One cell's value by label. Throws rather than printing `undefined` on a
 *  label that does not exist — a blank readout is what this is fixing. */
function floorCellValue(cells: readonly FloorCell[], label: string): string {
	const cell = cells.find((c) => c.label === label);
	if (cell === undefined)
		throw new Error(`flight floor: no ${label} cell to read`);
	return cell.value;
}

/** The arrival wait as the glass writes it (#521). */
function laneWaitText(wait: DirectorLaneWait): string {
	return withLaneWait(`WAIT · ${LANE_WAIT_REASON[wait.refusal]}`, wait.waitS);
}

/**
 * The corridor's two line styles. **Cool, and not the cue's colour**: §4 gives
 * cyan to "passive instrumentation and stable reference" and reserves amber and
 * green for the actionable prompt and the confirmed state, which is what the
 * throat carries. Red wins both, because §4 puts blocking danger above
 * everything.
 */
function tunnelStyle(state: DirectorState): {
	throat: TunnelLineStyle;
	corridor: TunnelLineStyle;
} {
	if (state.blocking)
		return {
			throat: { color: 0xff6e60, opacity: 0.95 },
			corridor: { color: 0xff6e60, opacity: 0.5 },
		};
	return {
		throat: state.aligned
			? { color: 0x96ffbe, opacity: 0.95 }
			: { color: 0xffd17a, opacity: 0.9 },
		corridor: { color: 0x78cdf5, opacity: 0.4 },
	};
}

/**
 * What the docking director actually painted on the glass this frame.
 *
 * Pixel geometry, not a second copy of the state: `state` below is the object
 * `docking-director.ts` returned, and everything beside it is where the draw
 * put it and in what state it painted it — the distinction `cockpitPrompt`
 * exists for.
 *
 * **It records what the draw decided, not that anything reached the canvas.**
 * The record is assembled at the end of the method whether or not the strokes
 * landed, so deleting every `ctx.stroke()` would leave it unchanged. That gap
 * is closed in the probe rather than here: `probe-docking.mjs` reads the
 * overlay's own pixels on the funnel ring, because a canvas is the one thing a
 * renderer cannot honestly self-report.
 */
interface DirectorRender {
	state: DirectorState;
	/** Screen centre — the nose, and the thing the axis marker is flown into. */
	centre: { x: number; y: number };
	/**
	 * Pixel radius of the tolerance ring — a **fixed gauge**, not a projection.
	 * At a 60° field of view check 2's 35° cone projects to 1.21 times half the
	 * canvas height, so a true ring is larger than the screen; the first build
	 * drew one and it read as arcs running off every edge.
	 */
	funnelRadiusPx: number;
	/** Whether the funnel, its marker and the nose datum were drawn: the
	 *  cockpit's gauge, absent in chase (#607 D2). The corridor is drawn in
	 *  both. */
	gauge: boolean;
	/** Where the nose marker was drawn: the true on-glass *direction* of the
	 *  docking axis, at a radius that is the error as a fraction of tolerance.
	 *  Whether that radius still means anything is `markerOffScale`, not a
	 *  property of the point — the coordinates are on canvas either way. */
	axisMarker: { x: number; y: number } | null;
	/** True when the nose error is past the gauge's range, so the marker has
	 *  stopped moving and no longer reads as a distance. */
	markerOffScale: boolean;
	/** How many of the corridor's rings are wholly in front of the eye. The
	 *  rings are world lines, so this is where they project, not what the
	 *  composer drew: the hull may hide any of them. */
	tunnelRingsDrawn: number;
	/**
	 * The throat's four corners projected to canvas pixels, or `null` when it
	 * did not project. A projection, not a draw: the hull may hide the throat
	 * there, and only the rendered frame says whether it did.
	 *
	 * Here because the corridor is what carries check 4 now that the roll ticks
	 * are gone, and "the rectangle turns with the slot" is a fact about the
	 * *geometry* that says nothing about whether a rolled pilot can read a roll
	 * error off the glass. The rectangle's screen-space tilt is that reading.
	 */
	throatCornersPx: { x: number; y: number }[] | null;
	/** Which state the funnel was **painted** in. The record carries it because
	 *  it is the one cue decision the draw makes rather than copies: without it
	 *  a funnel that stayed green past the tolerance passes every browser row. */
	funnelState: "clear" | "off-axis" | "blocked";
	/** The clearance line as drawn, and whether it was drawn as blocking. */
	clearanceText: string;
	blocking: boolean;
}

/** The set course's chain as last planned — one shape, named because the cache
 *  field and the method that fills it both spelled it out. */
interface CourseChain {
	destination: SystemRecord;
	nextHop: SystemRecord | null;
	remaining: number;
}

interface HologramGlyph {
	mast: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
	diamond: THREE.LineLoop<THREE.BufferGeometry, THREE.LineBasicMaterial>;
}

interface HologramSystem {
	root: THREE.Group;
	contactGlyphs: THREE.Group;
	mastGeometry: THREE.CylinderGeometry;
	diamondGeometry: THREE.BufferGeometry;
	glyphPool: HologramGlyph[];
	contactMaterial: THREE.LineBasicMaterial;
	targetMaterial: THREE.LineBasicMaterial;
	contactMastMaterial: THREE.MeshBasicMaterial;
	targetMastMaterial: THREE.MeshBasicMaterial;
}

interface CockpitHardware {
	text: CockpitReadouts;
	mesh: THREE.Group;
	scannerTexture: THREE.CanvasTexture;
	scannerCtx: CanvasRenderingContext2D;
	hologram: HologramSystem;
	flightInstrument: Instrument;
	targetInstrument: Instrument;
	throttleFill: THREE.Mesh;
	throttleFillMaterial: THREE.MeshStandardMaterial;
	instrumentKey: string;
}

/**
 * A quaternion's forward direction, in sim space.
 *
 * `-Z` is forward throughout — `buildShipMesh`'s callers read the hull back out
 * that way. Free rather than a method because two rotations want it and they
 * are not the same rotation: `nose()` asks the *ship's* orientation, and
 * `weaponAim()` the *camera's*, which differ whenever the pilot looks off the
 * nose. Written out twice, the pair looked like a copy rather than like a
 * distinction.
 */
function forwardOf(q: THREE.Quaternion): Vec3 {
	const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
	return v3(f.x, f.y, f.z);
}

/** A flown fleet ship's pose at one end of a step (node #664). */
interface FleetPose {
	pos: Vec3;
	vel: Vec3;
	nose: Vec3;
	up: Vec3;
}

/** A flown ship's pose now, copied off its flight state. */
const poseOfFlight = (flight: {
	ship: { pos: Vec3; vel: Vec3 };
	nose: Vec3;
	up: Vec3;
}): FleetPose => ({
	pos: { ...flight.ship.pos },
	vel: { ...flight.ship.vel },
	nose: flight.nose,
	up: flight.up,
});

/**
 * How near a projected carrier must be, beyond a step's closing travel, for
 * the step to be handed it (`Game.fleetOf`, `projectedMayMeet`): the reach of
 * the two largest hull boxes in the roster, so the early cut drops no pair
 * whose straight-line poses could meet.
 */
const FLEET_REACH_KM =
	2 *
	Math.max(
		...HULL_IDS.map((id) =>
			reachKm([hullBox(HULL_SPECS[id].env, HULL_SPECS[id].envCentre)]),
		),
	);

/** One session queue. Required loads adopt their result before a Game exists. */
let installedGame: Game | undefined;
const models = new ModelQueue(
	modelLoaders,
	async (id) => {
		await installedGame?.modelInstalled(id as ModelId);
	},
	undefined,
	async (id) => {
		await installedGame?.modelFailed(id as ModelId);
	},
	ON_DEMAND_MODELS,
);
async function requireModels(
	ids: readonly ModelId[],
	view = loadingPanel("game"),
	building = false,
) {
	await loadRequiredModels(
		ids.map((id) => modelLoaders[id]),
		view,
		{ then: building ? "building" : "done" },
	);
	if (installedGame)
		for (const id of ids) await installedGame.modelInstalled(id);
	models.adopt(ids);
}

class Game {
	leg: FlightLeg = newFlightLeg();
	/** Rock collision data, inlined in the bundle and decoded on first read, so it is available before the authored rock model installs. */
	readonly rockAssets = ROCK_ASSETS;

	readonly world: World;
	readonly renderer: THREE.WebGLRenderer;
	readonly composer: EffectComposer;
	/** The exact post-processing budget browser probes read back. */
	readonly exposure = EXPOSURE;

	/**
	 * The surface finishes this build was assembled with, for the same reason
	 * `exposure` is here: a probe reads the value the renderer used instead of
	 * carrying a second copy of it.
	 *
	 * A finish is module state, set at import and read by each builder as it
	 * runs, so what this captures is that state — **not**, as this comment
	 * claimed for a round, a value taken at the same moment as the meshes. A
	 * field initialiser runs before the constructor body, so this is strictly
	 * earlier than any mesh build; the two agree because nothing moves the module
	 * state in between, which is a different fact and a weaker one.
	 *
	 * A snapshot rather than a live read is the shape that matches the question —
	 * which finish the meshes on screen were *built* with, rather than what the
	 * module holds at the moment of asking. **Neither is correct under a
	 * mid-session switch**, and this comment claimed the snapshot was: a switch
	 * that also rebuilt the meshes would leave this stale and the probe's guard
	 * row green against a finish it was not calibrated for, which is #294's
	 * failure wearing a different hat. What makes the pair safe here is that
	 * nothing in the running game switches a finish at all — `setHullFinish` has
	 * one caller in `src/`, `model-viewer.ts`, which is the workbench and never
	 * sets `window.__seelite`. A build that did switch would need this read where
	 * the meshes are built, not at either end.
	 *
	 * `probe-light-rig.mjs` is the consumer: its painted-hull rows read absolute
	 * display codes, which are a property of the hull finish rather than of the
	 * lighting, and #294 is what it costs when the probe cannot say which finish
	 * it measured.
	 */
	readonly finishes = {
		hull: hullFinishId(),
		station: stationFinishId(),
	} as const;

	/** Background: stars only, no depth, re-centred on the camera each frame. */
	readonly backdropScene = new THREE.Scene();
	/** Far: system bodies at `FAR_SCALE`, angular size preserved. */
	readonly farScene = new THREE.Scene();
	/** Approach: close stars, planets, and moons at intermediate scale. */
	readonly approachScene = new THREE.Scene();
	/** Switchable from the perf panel; see `perf-panel.ts`. */
	private bloomPass!: UnrealBloomPass;
	/** The last pass: tone map, dither, vignette (#200). Public so a probe can
	 *  reach the dither's control arm through `window.__seelite`. */
	outputPass!: SeeliteOutputPass;
	/** #532's pass: the starbow, the dark, the flash, the tunnel and the rift's
	 *  lens. A composer pass, so it survives `rebuildSystem()`. Public so a probe
	 *  and `measure-witchspace-cost.mjs` can reach it through
	 *  `window.__seelite`, as `outputPass` is — `tsc` does not check those
	 *  scripts, so a private name would rename out from under them silently. */
	witchspacePass!: WitchspacePass;
	/**
	 * Resolution has exactly one owner, and it is the player's setting.
	 *
	 * This game is fill-rate bound — a planet filling the view costs its surface
	 * shader per pixel — so the buffer size is the largest single lever there
	 * is, and a retina panel makes it four times what the same window costs at
	 * ratio 1.
	 *
	 * There was briefly a second multiplier here, driven by the perf panel, and
	 * it multiplied with the setting rather than replacing it: panel at 50% and
	 * setting at 50% gave 25%, while the panel's readout reported only its own
	 * half. A diagnostic may not co-own player state. The panel prices the terms
	 * that are not settings; this one is a setting.
	 *
	 * **What was observed, and what it does and does not license.** The same
	 * view over a venusian gave 17 fps on a retina laptop panel and 70 on an
	 * external display. The 4:1 ratio matches the pixel counts, and an earlier
	 * version of this comment concluded "that is the pixel count and nothing
	 * else". It is not entitled to: two physical displays differ in refresh
	 * rate, compositor path, GPU power state and thermal headroom as well as in
	 * pixels, and the comparison controlled for none of them.
	 *
	 * The controlled test is a keypress and has not been run: set the setting to
	 * 50% on the *laptop*, where the buffer then matches the external display's,
	 * and see whether the rate does. Until then the honest reading is that
	 * resolution is a large lever — which the buffer sizes prove on their own —
	 * and not that it is the whole of that particular gap.
	 */
	readonly settings = new SettingsStore();

	/**
	 * Drop every held key.
	 *
	 * A dialog that takes `keydown` does not take back the keys already down:
	 * a throttle or pitch key held when the settings screen opens stays in this
	 * set, and the ship goes on flying behind a screen the player is reading.
	 * The settings screen calls this as it opens, and `probe-boot` fails if it
	 * stops.
	 */
	releaseHeldKeys() {
		this.keys.clearAll();
	}
	holdKey(key: string) {
		this.keys.press(key, "");
	}
	releaseKey(key: string) {
		this.keys.route({
			key,
			code: "",
			down: false,
			repeat: false,
			altKey: false,
			ctrlKey: false,
			metaKey: false,
			editable: false,
		});
	}
	/** How many keys the game currently believes are down — what `probe-boot`
	 *  asserts on, since "the ship kept flying" is otherwise only a comment. */
	get heldKeyCount() {
		return this.keys.down.size;
	}

	/**
	 * The throttle, 0..1.
	 *
	 * Read-only, and here for the same reason `heldKeyCount` is: the pad's
	 * triggers *trim* this value rather than setting it (#283), and "a light
	 * pull trims more slowly than a full one" is otherwise only a comment. The
	 * cockpit draws the throttle as a texture and a lit fill, neither of which a
	 * probe can read a number out of.
	 */
	get throttleFraction() {
		return this.leg.throttle;
	}

	/** The bloom pass, for the perf panel to switch. */
	get bloom() {
		return this.bloomPass ?? null;
	}
	/** Quality owns the default; the perf panel may override it until reset. */
	get bloomDefault() {
		return LIGHT_RIG.quality[this.settings.value.quality].bloom;
	}
	/** Near: ships, stations, anything at 1:1 kilometres. */
	readonly nearScene = new THREE.Scene();
	/** The cabin, alone, drawn last over a cleared depth buffer (#651).
	 *  `cabin-pass.ts` has why it is a scene of its own. */
	readonly cabinScene = new THREE.Scene();
	/** The cockpit's laser beams, drawn into the frame just before the cabin
	 *  so its fittings hide them (node #806). `beam-glass.ts` has why. */
	readonly beamLayer = new BeamLayer();
	/** The raider's beam as `drawCockpitBeams` placed it this frame, in
	 *  fractions of the frame, for the overlay's record of it. */
	private cockpitRaiderBeam: { from: FramePoint; to: FramePoint } | null = null;
	/** This frame's cockpit beams, reused so a firing frame allocates no list. */
	private readonly cockpitStrokes: BeamStroke[] = [];

	readonly backdropCamera: THREE.PerspectiveCamera;
	readonly farCamera: THREE.PerspectiveCamera;
	readonly approachCamera: THREE.PerspectiveCamera;
	readonly nearCamera: THREE.PerspectiveCamera;
	/** The near camera's pose and field of view, with planes that bracket the
	 *  cabin rather than the near layer (#651). */
	readonly cabinCamera: THREE.PerspectiveCamera;
	/** The cabin's pass, enabled only on a frame that draws the cabin. */
	private cabinPass!: RenderPass;
	private cabinPlanetshine: CabinPlanetshine | null = null;
	cabinPlanetshineGain = COURIER_PLANETSHINE_GAIN;
	cabinPlanetshineMask = true;
	cabinPlanetshineHighlight = true;
	/** Each world light the cabin is lit by, and its copy in the cabin's frame
	 *  (#651, the principal's ruling: the bay lights the cabin). */
	private readonly cabinMirrors = new Map<
		THREE.PointLight,
		{ copy: THREE.PointLight; holders: number }
	>();
	/** The near scene's stand-ins for one station's interior floods (#843).
	 *  The floods themselves are uncounted; these copies are added once and
	 *  only ever go dark by intensity, so the near scene's light count stays
	 *  put while stations cross layers and their detail changes. */
	private readonly interiorFloodPool: THREE.PointLight[] = [];

	/** Ship orientation. Positions live in `sim.ts`; this does not, and the
	 *  module docstring there says why. */
	readonly orientation = new THREE.Quaternion();

	/**
	 * The drawn object per body id — a `Mesh` for a sphere, a `Group` for a
	 * station, which is why this is typed as `Object3D` rather than `Mesh`.
	 *
	 * A station is not a sphere any more (#28): three procedural silhouettes,
	 * built in kilometres by `station-mesh.ts`. That is what `meshScale` below
	 * exists for.
	 */
	private readonly meshes = new Map<string, THREE.Object3D>();
	/**
	 * Each station's built mesh handle: the rotating part, the detail level it is
	 * currently drawn at, and the materials the clock drives (#36).
	 *
	 * The whole handle rather than just the spinner, because the render loop now
	 * has two things to write per station and they are computed from the same
	 * distance. The spin phase comes from `stationPose` in sim and nothing reads
	 * it back off the `Object3D` (`docking.md` §4.1); the detail level and the
	 * lights come from `station-mesh.ts`, driven by the same game clock.
	 */
	private readonly stationVisuals = new Map<string, StationMesh>();
	/** The shader surface for every body that is a sphere — star, planet, moon.
	 *  A station is not in here; `stationVisuals` above is its equivalent. */
	private readonly bodyVisuals = new Map<string, BodyVisual>();
	private readonly planetHalfRes = new PlanetHalfResolution();
	/** Read by the planet surface probe from the live render target. */
	planetHalfResState() {
		return this.planetHalfRes.snapshot();
	}
	setPlanetHalfResAllowed(allowed: boolean) {
		this.planetHalfRes.setAllowed(allowed);
	}
	/** The system's star. Every body's sun direction is measured from it, and it
	 *  is re-resolved by `buildBodies` — which a jump runs again (#187). */
	private starBody?: Body;
	/**
	 * Which layer each body is currently drawn in.
	 *
	 * Held rather than recomputed from the scene graph, because reading it back
	 * out of an `Object3D` is exactly what rule 2 above forbids — and because the
	 * hysteresis makes the answer depend on the previous frame, which the scene
	 * graph does not record.
	 */
	private readonly layers = new Map<string, "near" | "approach" | "far">();
	/**
	 * The face size of the cube each body was last asked to bake at (#208).
	 *
	 * The *request*, which is not the same fact as `BodyVisual.bakedFacePx()`:
	 * that one is `0` until the bake completes, so a handoff would restart the
	 * same bake on every frame if it read that. Held here rather than in the
	 * visual because it is the schedule's own bookkeeping, and the visual has no
	 * business knowing what layer it is in.
	 */
	private readonly bakeFacePx = new Map<string, number>();
	/**
	 * Bodies with a bake in flight, oldest first.
	 *
	 * A queue rather than a scan of every visual, so the per-frame cost of the
	 * schedule is the faces it draws and not the bodies it does not.
	 *
	 * A body re-baked while already queued is enqueued twice, and **it is the
	 * later duplicate that is dropped**: `stepBake` reads the visual's current
	 * bake rather than one carried on the entry, so the older entry steps the new
	 * bake and the body is served in its original place. The comment here said
	 * the opposite for four rounds (sage, PR #256, round 5). Cheaper than keeping
	 * the queue unique, and the ordering it costs is one body's turn.
	 */
	private readonly bakeQueue: string[] = [];
	/**
	 * The body allowed to hold the large cube pair.
	 *
	 * Reset every frame before the body loop, so it is last frame's answer while
	 * the loop runs — which is what lets the sizing decision be made in the same
	 * pass that computes the apparent radii. See the comment at its use.
	 */
	private widestBodyId: string | undefined;
	/**
	 * The focal length #207's bands are measured in, CSS pixels.
	 *
	 * Recomputed in `resize` rather than per frame — it is a function of the
	 * window and the field of view, and neither changes inside a frame. Seeded
	 * from the same call at construction so the first frame has a real value
	 * rather than a zero that would put every body in the smallest band.
	 */
	private focalPx = focalPx(window.innerHeight, 60);
	private shipMesh!: THREE.Group;
	/** Cockpit structure follows the ship, while the camera pans within it. */
	private cockpit!: CockpitHardware;
	private tuningKey = "";
	private tuningText = "";
	/** Exposed for the browser probe; sourced fresh from simulation every frame. */
	private readonly scannerContactBuffer: ScannerContact[] = [];
	scannerContacts: ScannerContact[] = this.scannerContactBuffer;
	/** The browser probe reads this live value instead of copying scanner range. */
	readonly scannerRangeKm = SCANNER_RANGE_KM;
	/** The sky: one group around the two point layers `backdrop.ts` builds —
	 *  `stars-faint`, the invented population, and `stars-systems`, the 255
	 *  systems that are actually there (#431). One group because the sphere is
	 *  re-centred on the camera every frame, and that is one position write
	 *  rather than two; named children because a probe asks which layer it is
	 *  looking at, and `children.find(isPoints)` cannot answer that. */
	private starGroup!: THREE.Group;
	private systemStars!: THREE.Points;
	private starMaterial!: THREE.ShaderMaterial;
	private readonly keys = new HeldKeys();
	/**
	 * The keys physically down, which `keys` is not once a screen has emptied
	 * it (`releaseHeldKeys`): added beside `keys` on a press and deleted on
	 * every release — heard in the capture phase (`releasePhysicalKey`), so a
	 * screen that stops a keyup there cannot keep it — and never cleared,
	 * because only a keyup says a key went
	 * up. Read by one thing — whether the eject control has been let go
	 * (`stepEjectControl`), which it must not be told by the Settings screen
	 * opening. It never flies or arms anything, so a release the window never
	 * saw leaves a stale entry that costs at most one dead eject press.
	 */
	private readonly keysPhysicallyDown: Pick<
		HeldKeys,
		"down" | "route" | "press"
	> = new HeldKeys();
	/** Primary mouse fire is held state, matching the keyboard laser control. */
	private mouseFiring = false;
	/**
	 * THROWAWAY #48's prototype, or `null` in normal flight.
	 *
	 * **Existence is the opt-in.** It is constructed only for `?combat=1`, so a
	 * production flight allocates nothing, intercepts no key and draws no
	 * prototype chrome — and deleting the prototype is deleting `combat-rig.ts`
	 * and this field, rather than unpicking eight guarded branches from paths
	 * that have nothing to do with combat (#61).
	 */
	readonly combatRig: CombatPrototypeRig | null;

	/** rAF handle, so the loop can be frozen and driven by hand. */
	private animationFrame = 0;
	/**
	 * Optional because frame attribution is a query-gated diagnostic. The
	 * default route never constructs or attaches one, so these two guarded reads
	 * are its entire footprint there and no timer query is issued.
	 */
	private frameAttribution: FrameAttribution | null = null;
	private frameAttributionEnable: Promise<FrameAttribution | null> | null =
		null;
	/** The mode `frameAttributionEnable` is building; see the replacement rule. */
	private frameAttributionEnableMode: FrameAttributionMode | null = null;
	private frameAttributionGeneration = 0;
	/**
	 * #352's Auto controller, constructed only while the row says `"auto"`.
	 *
	 * Null is the manual case, and it is the *whole* of the manual case: with no
	 * controller there is nothing to step, nothing to ask, and
	 * `effectiveRenderScale` returns the number the player chose. A controller
	 * that existed and was ignored would be a second opinion about the drawing
	 * buffer waiting for someone to read it by mistake.
	 */
	private adaptive: AdaptiveResolution | null = null;
	/**
	 * The multiplier the drawing buffer was last built with.
	 *
	 * Read when Auto starts, so switching it on over a planet begins at the rung
	 * the player is already looking at rather than jumping to 100%, stuttering,
	 * and climbing back down through every rung to where it began.
	 */
	private appliedRenderScale = 1;
	/** The display the controller's measurements were taken on; see `displaySignature`. */
	private adaptiveDisplay: string | null = null;
	private rendererInfoAutoReset: boolean | null = null;
	readonly audio = new AudioFX(PUNCH_SOUND.arm);
	/**
	 * The music synth (#560). Its worklet is loaded into the audio context on
	 * the gesture that opens it, and its readiness is a promise (#543 D8), so
	 * no cue waits on it. #548's director sends it the system's bed each frame
	 * (`stepMusicDirector`), and the docking computer's waltz (#603).
	 */
	readonly music = new Music();
	/**
	 * The pad (#283). Constructed here because construction reaches for nothing —
	 * `navigator` is touched inside `poll()` alone, which is rule 2 of the
	 * module's header and the reason it sits on the headless list.
	 */
	private readonly pad = new GamepadSource();
	/**
	 * The pad's last frame, or `null` before the first poll.
	 *
	 * Null rather than a synthetic disconnected frame: a probe that cancels the
	 * frame loop and steps the world by hand never polls, and a zeroed frame
	 * would let it read "a pad is present and holding nothing" — which is a
	 * different claim from "nobody has asked".
	 */
	private padFrame: PadFrame | null = null;
	/**
	 * Said once per session, not per frame: the pad cannot open an
	 * `AudioContext`, so a session begun on the pad is silent until any key or
	 * click. See `padAudioNotice`.
	 */
	private padAudioNoticeSaid = false;
	private frameBody: Body | null = null;
	private frameField: FieldPlan | null = null;
	/** View-local head direction. It does not change the ship's orientation. */
	headLook: HeadLook = "forward";
	private showCanopy?: (active: boolean) => void;
	private mfd?: import("./courier-deck/deck").CourierDeck;
	private get courierDeckActive() {
		return (
			!!this.mfd &&
			this.flownHull === "courier" &&
			this.view === "cockpit" &&
			!this.cabinHidden &&
			!this.photoMode &&
			!this.deathSequence &&
			!this.openingActive
		);
	}
	private faceCourierForward() {
		if (this.flownHull === "courier") this.setHeadLook("forward");
	}
	private turnMfd(side: "left" | "right") {
		if (this.courierDeckActive) this.mfd!.open(side);
		else this.setHeadLook(side);
	}
	private stepMfd(delta: number) {
		if (!this.courierDeckActive || !this.mfd!.cycle(delta))
			this.liveCockpit.stepTab(delta);
	}
	private rightTab: RightTab = "Flight";
	/** The right tab `?` replaced when it opened the Controls tab, restored when
	 *  it closes it (#370 D3). `null` when there is nothing to restore. */
	private controlsRestoreTab: RightTab | null = null;
	private leftTab: LeftTab = "Navigation";
	private wreckContacts = new Map<CarrierKey, DisplayContact>();
	/** The forward station console keeps its tab across a head turn while docked. */
	private stationConsoleTab: StationConsoleTab = "Market";
	private outfittingSlot = "h1";
	private outfittingCandidate = "";
	private requests = emptyRequests();
	private sweepReadings: SweepReading[] = [];
	private sweepCharge: SweepCharge | null = null;
	private sweepStatus = SWEEP_IDLE;
	private requestSelectedId: string | null = null;
	private requestMessage = "";
	private requestRevision = 0;
	private requestOffersCacheKey: string | null = null;
	private requestOffersCache: JobOffer[] = [];
	private arcOffersKey: string | null = null;
	private arcOffersCache: ArcStepOffer[] = [];
	private arcMergedFrom: JobOffer[] | null = null;
	private arcMergedWith: ArcStepOffer[] | null = null;
	private arcMerged: JobOffer[] = [];
	private readonly arcContents = new Map<number, SystemContents>();
	/** The delivery candidates for one docked station, kept apart from the
	 *  board's own cache: a market trade moves the deficit a procurement binder
	 *  reads, and re-binding for that must not regenerate the contents of every
	 *  system within a jump. */
	private requestDestinationsKey: string | null = null;
	private requestDestinations: ReturnType<typeof deliveryCandidates> = [];
	/**
	 * What `localStorage` had, read once at boot (#381 S3).
	 *
	 * One read rather than one per consumer: the rows and the notices are two
	 * halves of the same answer, and a second `loadLayout()` would report a
	 * blob that the first had already replaced.
	 */
	private readonly storedLayout = loadLayout();
	/**
	 * The layout in force, `(command, trigger, scope)` rows (#381).
	 *
	 * **The Game's state and not the registry's module state.** A finish was
	 * module state once and every test that set one owed an `afterEach`; a
	 * leaked layout is the same shape with a worse failure, since it flies the
	 * next test's ship. It starts as whatever the store handed back — the
	 * shipped table when nothing was stored, or when nothing stored could be
	 * applied.
	 */
	private bindings: Layout = this.storedLayout.layout;
	/**
	 * What was wrong with the blob that was read, until a save replaces it.
	 *
	 * Held rather than re-derived, because it is a fact about the *blob* and
	 * not about the layout now in force: a rejected row leaves no trace in the
	 * table it failed to change. `retiredBySave` is the store's own rule for
	 * which half that is; the test was `kind !== "collision"` written here, so
	 * a sixth kind would have been classified by its reader (sage round 2).
	 */
	private storedNotices: readonly LayoutNotice[] =
		this.storedLayout.notices.filter(retiredBySave);
	/** Set when a write was refused — a private window, a full quota. The
	 *  rebind still flies; it just will not survive the page. */
	private layoutUnsaved = false;
	/** The band the Controls tab prints. Written by `refreshNotices`, which is
	 *  the one statement of what it is made of. */
	private layoutNotices: readonly LayoutNotice[] = [];
	/** Commander-owned mutable commerce state; no renderer may write it. */
	private commander = (() => {
		const c = newCommander(bootHull(ASKED_HULL, null).hull);
		return withAccount(c, accountOf(c));
	})();

	/**
	 * The hull being flown — handling, mesh, condition capacity and berth
	 * envelope all read it (#583 D2, #584).
	 *
	 * Equal to `commander.hull` except while a hull bought where no berth fits
	 * it waits to be delivered on launch (#556 D10): then the commander owns
	 * the new hull and the ship in the berth is still the old one.
	 */
	private flownHull: HullId = this.commander.hull;

	/** A hull bought while docked that takes over at the next launch (D10). */
	private hullOnLaunch: HullId | null = null;

	/** The flown ship's handling, derived once per hull and flown mass (#865):
	 *  `flightPerformance` is pure, and the mass moves only when something is
	 *  bought, sold, taken aboard or lost. The key is the exact mass rather
	 *  than a step of it, because a cargo change is an event and not a
	 *  per-frame drift, so an exact key rebuilds once per change. */
	private flownPerformanceOf: {
		hull: HullId;
		massT: number;
		perf: FlightPerformance;
	} | null = null;

	/** Everything the pointer holds, gone: the delta and the flick being read.
	 *  The one place besides `takePointer` that zeroes the delta (#641). */
	private dropPointer() {
		this.mouseDx = 0;
		this.mouseDy = 0;
		this.flickMeter.reset();
	}

	/** This frame's pointer delta, consumed. */
	private takePointer() {
		const taken = { dx: this.mouseDx, dy: this.mouseDy };
		this.mouseDx = 0;
		this.mouseDy = 0;
		return taken;
	}

	/**
	 * #641's flight-test readout: the speed at which this hull's couple stops
	 * paying a delta in full, and the last and the hardest flick — its peak
	 * speed and how much of what it asked for reached the rate, after the spike
	 * guard and the couple. `deliveredRadS` and `paid` are null for a flick
	 * flown with the assist on, because `stepAngular` reports nothing unpaid
	 * there. Pasted from the console as `__seelite.pointerReadout`.
	 */
	get pointerReadout() {
		const a = this.flownPerformance.angularAuthority;
		const read = (f: Flick | null) =>
			f && {
				peakPxS: Math.round(f.peakPxS),
				askedRadS: +f.askedRadS.toFixed(3),
				deliveredRadS: f.assisted ? null : +f.deliveredRadS.toFixed(3),
				assisted: f.assisted,
				paid: f.assisted ? null : +(f.deliveredRadS / f.askedRadS).toFixed(2),
				durationS: +f.durationS.toFixed(2),
			};
		const sensitivity = this.settings.value.mouseSensitivity;
		return {
			hull: this.flownHull,
			assist: this.assist,
			mouseSensitivity: sensitivity,
			couplePxS: {
				pitch: Math.round(couplePxS(a.pitch, sensitivity)),
				yaw: Math.round(couplePxS(a.yaw, sensitivity)),
			},
			lastFlick: read(this.flickMeter.last),
			hardestFlick: read(this.flickMeter.hardest),
		};
	}

	/** The flown hull's collision solid (`collision.md` §2.3, P1): its box,
	 *  about its measured centre. Cached on the hull like the performance. */
	private flownSolidOf: {
		hull: HullId;
		deployed: boolean;
		solid: readonly Primitive[];
	} | null = null;

	private get flownSolid(): readonly Primitive[] {
		const spec = HULL_SPECS[this.flownHull];
		const deployed = spec.cutter !== undefined && this.drill?.extension >= 1;
		if (
			this.flownSolidOf?.hull !== this.flownHull ||
			this.flownSolidOf.deployed !== deployed
		) {
			this.flownSolidOf = {
				hull: this.flownHull,
				deployed,
				solid: deployed
					? shipPrimitives(spec, true)
					: [hullBox(spec.env, spec.envCentre)],
			};
		}
		return this.flownSolidOf.solid;
	}

	/** What the flown ship weighs now, tonnes: `flownMassT` over the flown
	 *  hull, the commander's hold and the entrusted lots aboard. */
	get flownShipMassT(): number {
		return flownMassT(
			this.flownHull,
			this.commander,
			custodyTonnesAboard(this.requests, this.commerceWorld),
		);
	}

	private get flownPerformance(): FlightPerformance {
		const massT = this.flownShipMassT;
		const cached = this.flownPerformanceOf;
		if (cached?.hull === this.flownHull && cached.massT === massT)
			return cached.perf;
		const perf = flightPerformance(this.flownHull, {}, massT);
		this.flownPerformanceOf = { hull: this.flownHull, massT, perf };
		return perf;
	}

	/** The flown hull's envelope, which a berth's fit predicate compares
	 *  against (§13.2) — the *measured* box of the selected variant (#181). */
	private get flownEnvelope() {
		return HULL_SPECS[this.flownHull].env;
	}

	/** A whole ship of the flown hull. A function, because a condition is
	 *  mutable state and every caller needs its own. */
	private flownFullCondition(): ShipCondition {
		return fullCondition(this.flownHull, this.flownCapacity());
	}

	/** The flown ship's fitted bank (#925). The commander's loadout is the
	 *  flown hull's only once that hull is flown: a hull waiting for the launch
	 *  (#556 D10) leaves the old one on its stock fit until it takes over. */
	private flownCapacity() {
		const loadout =
			this.commander.hull === this.flownHull
				? this.commander.loadout
				: stockLoadout(this.flownHull);
		return fittedCapacity(this.flownHull, loadout);
	}
	/**
	 * The three ladders' banked record (#183), saved beside `commander` so a
	 * death's revert to the last dock's commander (#654) moves credits and
	 * rungs together. Its play log is the exception: `playedS` keeps the time
	 * flown before the death.
	 */
	private ladders: LadderRecord = emptyLadderRecord();
	/**
	 * Credit earned since the last dock (#183 D7): kills and first arrivals.
	 * **Never saved** — `commanderRecord` has nowhere to put it — so a death,
	 * which restores the last dock's commander, and a mid-flight save both lose
	 * it. The next dock banks it.
	 */
	private ladderPending: PendingCredit = emptyPending();
	/** The game-owned per-galaxy state holds the station deficit map. */
	private commerceWorld!: WorldState;
	/** #89's D7 flag, chosen at new game and never edited. Read by the death
	 *  path, not enforced by it — see `save-store.ts`. */
	private permadeath = false;
	/** #408 D4: New game's guided or free choice, chosen at new game and never
	 *  edited. Public because the First day surfaces and the probes read it. */
	firstDay: FirstDayChoice = "free";
	/** #408: station control's lines to a guided pilot this session, for the
	 *  Communications log. Session state for the hails' reason: a line of
	 *  console text is not a saved fact. */
	private readonly firstDayLog: RaiderLogLine[] = [];
	/** What the last death took, on the Communications log for this session
	 *  (node #704): the record the docked console's message line is not. */
	private wakeLog: RaiderLogLine | null = null;
	/** The wake this page showed, for a probe to read beside the console. */
	wakeShown: DeathWake | null = null;
	/** The step last logged, so a line is written when the step changes. */
	private firstDayLastStep: FirstDayStepId | null = null;
	/** The station the day ended at, while the ship is still in its berth. */
	private firstDayClosingStation: string | null = null;
	/** Set by the load arm, read once by the constructor: a restored ship keeps
	 *  the attitude it was saved with rather than being turned to face a star. */
	private restoredAttitude = false;
	/** The save, once the boot has opened a store. Null in every workbench
	 *  route and in a probe that did not ask for one, so every call site is a
	 *  no-op there rather than a guard at each. */
	saveStore: SaveStore | null = null;
	/** Why the boot's load refused, if it did. D9: the player is told which
	 *  Commander failed and why; the record itself is left alone. */
	saveFault: string | null = null;
	/**
	 * Whether the world clock is held (`persistent-world-state.md` §11.2 step 4,
	 * S7). The frame loop still draws and polls the pad; the step receives no
	 * time. Held from construction until the boot attaches a store or the
	 * player chooses Continue, so a permadeath choice still finds the clock at
	 * zero.
	 */
	clockHeld = false;
	/** Photo holds the world independently of menus, so closing either cannot unpause the other. */
	photoMode = false;
	private photoPreviousView: "cockpit" | "chase" = "cockpit";
	private photoNotice: HTMLDivElement | null = null;
	get simulationHeld() {
		return this.clockHeld || this.photoMode;
	}
	/**
	 * A page opened on a postcard recipe (#406): a read-only viewer. It builds
	 * the recipe's place, never runs the frame loop, takes no input and attaches
	 * no store — the boot branch that sets it writes nothing, and the
	 * constructor installs none of the listeners that could change a setting,
	 * a layout or the world.
	 */
	readonly postcardViewer: boolean;
	/**
	 * `clear` composition (#406): the cockpit eye with the cabin not drawn. Only
	 * a postcard capture sets it, and only for the frame it draws.
	 */
	private cabinHidden = false;
	/**
	 * Called once, on the frame the hull reaches zero (#324) or the escape pod
	 * goes (#660, node #704), with which of the two it was. The boot sets it:
	 * it restores the launch at that cost, or opens the Commander overlay when
	 * there is nothing to restore.
	 */
	onDeath:
		| ((cause: DeathCause, destruction?: DestructionCause) => Promise<void>)
		| null = null;
	/** Set when the hull reaches zero. The clock holds from then on. */
	dead = false;
	private readonly death = new DeathPresentation({
		attach: (object) => this.nearScene.add(object),
		blackOutCabin: () => this.blackOutCabin(),
		play: (cue) => this.play(cue),
		reconcilePointerLock: () => this.reconcilePointerLock(),
		showOutside: () => {
			this.view = "chase";
		},
		ship: () => ({
			pos: this.world.ship.pos,
			reachKm: HULL_REACH_KM[this.flownHull],
		}),
		goDark: () => {
			this.audio.silence();
			this.music.send({ type: "stop", at: "now", fadeS: 0 });
			this.killExplosions.clear();
			this.shipMesh.visible = false;
		},
	});
	get deathSequence(): DeathSequence | null {
		return this.death.sequence;
	}
	get deathWriteSettled(): boolean {
		return this.death.writeSettled;
	}
	set deathWriteSettled(settled: boolean) {
		this.death.writeSettled = settled;
	}
	private get deathExplosions() {
		return this.death.explosions;
	}

	private blackOutCabin(): void {
		this.updatePhotoNotice();
		this.view = "cockpit";
		this.setHeadLook("forward");
		this.releaseHeldKeys();
		this.liveCockpit.setVisible(false);
		for (const face of this.cockpit.text.faces.values())
			face.mount.visible = false;
		for (const child of this.cockpitSeat?.children ?? []) {
			if (child.name !== "cockpit-model") child.visible = false;
		}
		this.cockpit.mesh.traverse((object) => {
			if (object instanceof THREE.PointLight) object.intensity = 0;
		});
	}

	beginDeathSequence(
		destruction?: DestructionCause,
		cause: DeathCause = "destroyed",
	): Promise<void> {
		const fleet = this.fleetOf(0).map((ship) => ({
			id: ship.id,
			motion: ship.motion,
		}));
		const camera = lostShipCamera(
			{
				system: this.world.system,
				gameTime: this.world.gameTime,
				pos: { ...this.world.ship.pos },
				reachKm: HULL_REACH_KM[this.flownHull],
				nose: this.nose(),
				up: this.shipUp(),
				wrecks: this.derelictSolids(0),
				fleet,
				impactBodyId: this.lastCollisionImpact?.bodyId,
			},
			destruction,
			cause,
		);
		return this.death.begin(camera, cause);
	}
	/** The Commander overlay, once the boot has mounted it (§11). */
	commanderOverlay: CommanderOverlayHandle | null = null;
	/** The save-fault badge (`hud-and-scanner.md` §5.3), once mounted. */
	saveBadge: SaveBadgeHandle | null = null;
	/** Docked console screens rebuild only when a printed value can change. */
	private stationConsoleCache: LiveCockpitState["stationConsole"] = null;
	private stationConsoleCacheKey: string | null = null;
	private stationConsoleCacheStationId: string | null = null;
	/** Last whole game second at which the cached market was checked. */
	private stationConsoleMarketSampleS: number | null = null;
	/** #445's bid column, memoised on the key the priced rows were built under. */
	private holdBidsCache: HoldBids = null;
	private holdBidsCacheKey: string | null | undefined = undefined;
	private stationConsoleRevision = 0;
	private stationServicesKey = "";
	private txSeq = 0;
	private readonly refinery = new RefineryDesk({
		dock: () => this.dockedStationContext(),
		world: () => this.commerceWorld,
		gameTime: () => this.world.gameTime,
		cargo: () => this.commander.cargo,
		commanderRecord: () => this.commanderRecord(),
		saveStore: () => this.saveStore,
		txSeq: () => this.txSeq,
		setTxSeq: (txSeq) => {
			this.txSeq = txSeq;
		},
		adopt: (world, commander) =>
			this.adopt(
				"refinery",
				{ holdings: { ...this.holdings(), commander }, world },
				null,
			),
		refresh: () => this.updateCockpit(),
	});
	get refineryView(): RefineryDesk["view"] {
		return this.refinery.view;
	}
	set refineryView(view: RefineryDesk["view"]) {
		this.refinery.view = view;
	}
	get refinerySaving(): boolean {
		return this.refinery.saving;
	}
	get refineryNotice(): string | null {
		return this.refinery.notice;
	}
	/**
	 * What the till last said when it said no (#443).
	 *
	 * `transactStation` used to do `if (!result.accepted) return;`, so a refusal
	 * was computed, named and then dropped — a hold that had no room read as a
	 * press that did nothing. It is held here rather than in the view for the
	 * reason `requestMessage` is: the view is a projection, and the state that
	 * produced the refusal lives on this side.
	 */
	private stationConsoleMessage: string | null = null;
	scoopNotice = false;
	private restoringDocked = false;
	/**
	 * What the Navigation list is narrowed to.
	 *
	 * Held here rather than inside `LiveCockpit` because the filter decides
	 * which rows exist, and the rows decide which bodies get an ETA — which is
	 * `timeToBody`'s integration. A panel that owned the filter privately would
	 * make the cost of a frame a fact the game could not see.
	 */
	private navFilter: NavFilter = { kinds: [], query: "" };
	/** Per-row arrival estimates, refreshed on `ETA_INTERVAL_S`. */
	private readonly navEtaCache = new Map<string, number | null>();
	private navEtaAt = Number.NEGATIVE_INFINITY;
	/** Last rendered Navigation order; tiny range changes do not reshuffle it. */
	private navOrder: string[] = [];
	/** The Galaxy Map tab's chart, while that tab is open. */
	private chart: GalaxyChart | null = null;
	/** Which mount request is current; see `setChartHost`. */
	private chartGeneration = 0;
	private readonly headRotation = new THREE.Quaternion();
	private readonly viewRotation = new THREE.Quaternion();
	private readonly liveCockpit: LiveCockpit;
	/** A copy, not the module's object: the dials mutate this, and the spec's
	 *  own figures stay reachable as `DEFAULT_CRUISE` for the reset key. */
	cruiseParams: CruiseParams = { ...DEFAULT_CRUISE };
	/** §7's drive charge, AU. Starts full — the flown hull's `chargeAu` (#554) —
	 *  and a guided new game spends none of it on the docked start (#408); a
	 *  free one starts in flight with it full. */
	chargeAu = HULL_SPECS[this.commander.hull].chargeAu;
	/**
	 * §8's hyperspace wind-up, or the idle state (#187).
	 *
	 * Public for the reason the cruise regime's state is: a probe has to be able
	 * to drive it and read it. Session state rather than world state — the
	 * charge is something the player started, and `sim.ts` owns only what a
	 * `World` is.
	 */
	jumpCharge: JumpCharge = idleCharge();
	/**
	 * #532's transition across the jump — entry, cut, exit — as the state
	 * machine `witchspace.ts` owns. Fed by events (`setWitchspace`), never read
	 * off `jumpCharge`: the charge is idle at the cut, after a cancel and when
	 * nothing charged, and the effect has to tell those apart.
	 */
	witchspace: WitchspaceState = idleWitchspace();
	/**
	 * #195 D4's phase handle: the phase the transition is drawn at while a
	 * strip is captured, or `null` while it runs. Set only by
	 * `holdWitchspace`; the game never holds it.
	 */
	private witchspaceHeldAt: number | null = null;
	/** The world-anchored exit (#195 D2) of the last arrival, while it lasts.
	 *  Public for `probe-witchspace.mjs`, for `witchspacePass`'s reason. */
	arrivalRift: ArrivalRift | null = null;
	/**
	 * The committed destination (`galaxy-route.ts`'s `Course`), or `null`.
	 *
	 * **Owned here rather than by the chart**, which is what makes it survive
	 * closing the Navigation tab — the chart is disposed on every tab toggle and
	 * a course held inside it went with it. `persistent-world-state.md` §8's
	 * rule is that the *intent* is the thing: the chain is re-derived from
	 * wherever the ship actually is, so an off-plan jump is a re-plan rather
	 * than a desync. It is not saved: #89 owns save/load and the galaxy
	 * envelope has no field for it yet.
	 */
	course: Course | null = null;
	/** Why the last jump was refused, or what it did — shown on the glass beside
	 *  the cruise prompt. Empty when there is nothing to say. */
	jumpNotice = "";
	/** What the drop-out and the readouts are measured against (§6: selection is
	 *  a convenience, never a rail). */
	targetId: string | null = null;
	/**
	 * #5's flight assist, a player toggle defaulting on.
	 *
	 * Remembered rather than applied inside cruise, which is a distinct dynamic
	 * that does not honour it (#10 §1) — so leaving cruise puts the ship back in
	 * whichever regime it was flying before.
	 */
	assist = true;
	/** #5 made cockpit the default and chase a toggle. The hull is hidden in
	 *  cockpit, which is what makes the HUD markers load-bearing. */
	view: "cockpit" | "chase" = "cockpit";
	/** The orbit's yaw about the ship's own up axis; zero is directly astern.
	 *  The probes read and write the two halves by name. */
	get chaseYaw() {
		return this.leg.chaseOrbit.yawRad;
	}
	set chaseYaw(yawRad: number) {
		this.leg.chaseOrbit = { ...this.leg.chaseOrbit, yawRad };
	}
	/** The orbit's height above the ship's horizontal plane, ±π/2 at the poles. */
	get chaseElevation() {
		return this.leg.chaseOrbit.elevationRad;
	}
	set chaseElevation(elevationRad: number) {
		this.leg.chaseOrbit = { ...this.leg.chaseOrbit, elevationRad };
	}
	/** Every vent the last step fired: the sim's firing table, which the
	 *  plumes draw (`flight-model.md` §3.8.1, #621). Empty on every path that
	 *  flies no vent — docked, a placed attitude. A cruise turn fires the
	 *  attitude vents and is drawn like any other (#647). */
	ventFiring: VentLevels = {};
	/** §3.8.1's cue: which family's marker is pulsing, and since when
	 *  (`vent-cue.ts`). On the game clock, so a held clock holds it. */
	saturationCue: SaturationCue = quietCue();
	/** What the markers last drew the cue at — each family's alpha multiplier,
	 *  1 when its marker is steady — for a probe that reads pixels against it. */
	saturationRender: { linear: number; angular: number } | null = null;
	/** The flown hull's plumes, a sibling of `shipMesh` in the near scene. */
	ventPlumes!: VentPlumes;
	/** The docking computer's attitude hold. It remembers the attitude the
	 *  computer wanted last frame, whose spin it asks for on top, so it is
	 *  reset on every frame the computer does not fly (`AttitudeFollower`). */
	private readonly computerFollower = new AttitudeFollower();
	/** Pointer movement accumulated since the last step, in pixels. Consumed
	 *  each frame — a delta applied twice is a ship that turns at the frame
	 *  rate rather than at the hand's speed. */
	private mouseDx = 0;
	private mouseDy = 0;
	private readonly flickMeter = new FlickMeter();
	/** Producers register stable objects; only selection and scanner merge them. */
	private readonly contacts: DisplayContact[] = [];
	private registerContact(contact: DisplayContact) {
		if (!this.contacts.includes(contact)) this.contacts.push(contact);
	}
	private unregisterContact(contact: DisplayContact) {
		const at = this.contacts.indexOf(contact);
		if (at >= 0) this.contacts.splice(at, 1);
	}
	readonly missileCombat = new MissileCombat();
	/**
	 * The raider's hull and scanner contact, built once and reused by every
	 * encounter. Render only moves them, so a new encounter never allocates and
	 * nothing a leg could inherit is assigned on the display path.
	 */
	private readonly raiderMesh = (() => {
		const root = buildShipMesh(
			RAIDER_HULL_ID,
			HULL_SPECS[RAIDER_HULL_ID].variant,
		).root;
		root.name = "raider";
		return root;
	})();
	/** Whether `raiderContact` is registered. Kept beside it rather than read
	 *  off the contact list, which only selection and the scanner read. */
	private raiderListed = false;
	private readonly raiderContact: DisplayContact = {
		id: "",
		name: "",
		kind: "ship",
		pos: v3(),
		velocity: v3(),
		radiusKm: RAIDER_CONTACT_RADIUS_KM,
		color: 0xff6a4a,
		shipType: RAIDER_HULL_ID,
		standing: null,
		scannerClass: "hostile",
	};
	/** #43: the pirate relay's plan for the system the ship is in, cached by
	 *  system index. Pure in the system, so never saved. */
	private relayPlanCache: RelayPlan | null = null;
	private relayPlanSystem = -1;
	/** Hull points left on the relay this visit. Flight state: not saved, and
	 *  a jump leaves it behind (`clearSystemScopedState`). */
	relayHull = RELAY_INTEGRITY;
	/** The instance the hull belongs to: a replacement starts whole (sage
	 *  #350 — the replacement inherited the wreck's zero and died on one pulse). */
	private relayHullInstance = 0;
	/** #515: what each relay and tender has called this session. Keyed by
	 *  carrier key, which carries the system, so a jump keeps it; a reset to the
	 *  start clears it, and a reload starts it empty and re-draws from ordinal
	 *  zero rather than re-rolling. */
	private defenderWatches: DefenderWatches = {};
	private relayListed = false;
	private readonly relayContact: DisplayContact = {
		id: "",
		name: RELAY_NAME.toUpperCase(),
		kind: "relay",
		pos: v3(),
		velocity: v3(),
		radiusKm: RELAY_HIT_RADIUS_KM,
		color: 0xff6a4a,
		standing: null,
		scannerClass: "hostile",
	};
	private readonly relayMesh = buildRelayMesh();
	/** What this frame read of the relay, for the renderer and the glass. */
	private relayView: RelayView | null = null;
	/** #351: the relay's repair tender, while it is there. Its hull is flight
	 *  state like the relay's; its kill is the world's. */
	private tenderView: { key: CarrierKey; since: number; entry: Vec3 } | null =
		null;
	/** The tug's shields and hull this visit (#351 Q13: ship shields, like any
	 *  ship in a fight). Flight state like the relay's hull. */
	private tenderCondition: ShipCondition = fullCondition(RELAY_TENDER_HULL_ID);
	private tenderListed = false;
	private readonly tenderContact: DisplayContact = {
		id: "",
		name: RELAY_TENDER_NAME.toUpperCase(),
		kind: "ship",
		pos: v3(),
		velocity: v3(),
		radiusKm: RELAY_TENDER_HIT_RADIUS_KM,
		color: 0xff6a4a,
		shipType: RELAY_TENDER_HULL_ID,
		standing: null,
		scannerClass: "hostile",
	};
	private readonly tenderMesh = (() => {
		const root = buildShipMesh(
			RELAY_TENDER_HULL_ID,
			HULL_SPECS[RELAY_TENDER_HULL_ID].variant,
		).root;
		root.name = "relay-tender";
		return root;
	})();
	/** Current-system Traffic authority is pure; these are disposable presentation caches. */
	private trafficSystemIndex = -1;
	private trafficTick = Number.NaN;
	/** Game time represented by the current authoritative `trafficRoutes`. */
	private trafficProjectionAtS = Number.NaN;
	/** Prior authoritative pose set, retained only for one-tick presentation interpolation. */
	private readonly trafficPreviousRoutes = new Map<
		CarrierKey,
		SystemTrafficProjection
	>();
	private trafficPreviousProjectionAtS = Number.NaN;
	/** Home roster only; foreign candidates are kept separately. */
	private trafficActors: TrafficActor[] = [];
	private trafficInbound: TrafficActor[] = [];
	private readonly trafficHaulers = new Map<CarrierKey, HaulerPlan>();
	private readonly trafficContentsCache = new Map<
		number,
		ReturnType<typeof generateContents>
	>();
	private readonly trafficRifts = new Map<string, ArrivalRift>();
	private readonly trafficJumpSounds = new Map<string, number>();
	private readonly trafficContacts = new Map<CarrierKey, DisplayContact>();
	private readonly trafficMeshes = new Map<CarrierKey, THREE.Group>();
	/**
	 * Ordinary carriers the player has fired on (`civilian-control.md` H2, H3):
	 * flown rather than projected while engaged. An engagement ends in a kill
	 * or, in this change, when the ship leaves the materialization band.
	 */
	private readonly trafficEngagements = new Map<CarrierKey, Engagement>();
	/** Node #637: the plumes on every NPC hull that fires — the raider and
	 *  engaged Traffic — each drawn from its own flight's firing table. */
	private readonly npcPlumes = new NpcPlumes();
	readonly killExplosions: KillExplosions = buildKillExplosions();
	/**
	 * The hails this session has heard (`#396` §3), newest last, capped at
	 * `HAIL_LOG_KEEP`.
	 *
	 * **Session state, deliberately, and the one line in the Communications log
	 * that is not a derivation.** `raider-log.ts` keeps no store and derives
	 * every line from world state; a hail is an event that happened to this
	 * pilot, and there is no world row that says "this carrier hailed at T"
	 * because nothing about the victim changed at T — a struck Clean carrier that
	 * was merely shot at, shields still up, is written nowhere. #396 chose the
	 * loss on reload over a saved fact: the 30-minute decay makes a forgotten
	 * hail a small loss, and a saved one would be a §7 state domain for a line
	 * of console text.
	 */
	private readonly hails: { line: RaiderLogLine; callsign: string }[] = [];
	/**
	 * The charges for sustained fire this session has been told about, newest last,
	 * capped the same way (#457).
	 *
	 * **Its own list and not the hails'**, for two reasons that agree. A hail is
	 * the victim speaking and a charge is the law, so the rail's HAILS value —
	 * which reads this session's hail store for who is transmitting — would
	 * start naming a carrier that said nothing. And
	 * `scripts/probe-witnesses.mjs` pins the incident at one hail and one alert
	 * by the divert, reading `trafficReadout().hails`: reusing that store would
	 * turn a real check red for a reason that has nothing to do with the rule it
	 * holds.
	 *
	 * Session state for the hail's own reason (#396, above): there is no world
	 * row saying "this pilot was told at T", the charge's own mark is already in
	 * `commerceWorld`, and a reload inside the 30-minute decay costs the pilot
	 * the console's memory of a sentence and nothing the law reads.
	 */
	private readonly charges: RaiderLogLine[] = [];
	/**
	 * Which carriers have already hailed, **bucketed by the galaxy whose law
	 * spent the hail**.
	 *
	 * The bucket is the scope, not a label on the entry: a `CarrierKey` is unique
	 * to a system *within* a galaxy (`carrier-key.ts`), so the same key in the
	 * next galaxy is a different carrier and a flat set would quietly refuse it
	 * its hail. And the bucket is what an incident's ending can release in one
	 * act — see `settleIncidentLists`, where the guard expires on the law's own
	 * reading of the same clock that clears the hearers and the charge list, so a
	 * carrier the pilot let out of its incident hails again the next time it is
	 * shot at rather than being mute for the rest of the session.
	 */
	private readonly hailed = new Map<number, Set<CarrierKey>>();
	private readonly trafficForward = new THREE.Vector3(0, 0, -1);
	private readonly trafficNose = new THREE.Vector3();
	private readonly trafficUp = new THREE.Vector3();
	private readonly trafficOrigin = new THREE.Vector3();
	private readonly trafficAttitude = new THREE.Matrix4();
	private readonly trafficToQuaternion = new THREE.Quaternion();
	/** Selected-target-first admission and release hysteresis for glass labels. */
	private readonly markerLabels = new MarkerLabelDeclutter();
	private readonly trafficExactParked = new Map<
		CarrierKey,
		TrafficProjection
	>();
	private readonly trafficCruiseCache: TrafficCruiseCache = new Map();
	private readonly trafficLanePointArrivalCache: TrafficLanePointArrivalCache =
		new Map();
	/** Berths already granted to physical visits; prevents historical route rewrites. */
	private readonly trafficBerthCache: TrafficBerthCache = new Map();
	/** Actors shown parked while their authoritative canonical replay warms. */
	private readonly trafficColdActors = new Set<CarrierKey>();
	/** Cold canonical replays share a bounded per-frame warm-up budget. */
	private trafficWarmIndex = 0;
	/** Probe-visible readback of the pure projections used for this frame. */
	readonly trafficRoutes: SystemTrafficProjection[] = [];
	/** Explicit transient player events consumed by canonical Traffic replay. */
	readonly trafficPlayerTimeline: TrafficArbitrationEvent[] = [];
	/** Completed and active Carrier lane commitments retained for canonical replay. */
	private readonly trafficCarrierTimeline: TrafficArbitrationEvent[] = [];
	private readonly playerLaneRequests = new Map<string, PlayerLaneRequest>();
	private launchHold: LaunchHold | null = null;
	/**
	 * The parked review fleet, gated on `?fleet`.
	 *
	 * Off by default because thirty-six hulls is a showroom, not a star
	 * system: these targetable, scannable hulls have no behaviour or collision.
	 * Behind the gate it is honest — a static display arrangement, anchored
	 * once, with no entry in `sim.ts` and no roster meaning. #26 still owns
	 * anything that is meant to be a ship rather than a picture of one.
	 */
	private readonly fleetReview = new URLSearchParams(
		window.location.search,
	).has("fleet");
	private fleet: {
		mesh: THREE.Object3D;
		slot: FleetSlot;
		contact: DisplayContact;
	}[] = [];
	private fleetAnchored = false;
	/** The speed law's masses, rebuilt once per clock value. See `masses()`. */
	private massesCache: Mass[] | null = null;
	private massesAt = Number.NaN;
	/** The overlay the markers are drawn on: a 2D canvas over the WebGL one. */
	private overlay!: HTMLCanvasElement;
	private overlayCtx!: CanvasRenderingContext2D;
	/** Reused while steering an active detour; cruise must not make per-frame Three allocations. */
	private readonly detourDirection = new THREE.Vector3();
	private readonly detourCurrentNose = new THREE.Vector3();
	private readonly detourOrientation = new THREE.Quaternion();
	private readonly detourForward = new THREE.Vector3(0, 0, -1);
	private warp!: WarpField;
	private lastTime = 0;
	private hud: HTMLElement;
	/** The old text HUD stays probe-addressable without taxing the live cockpit. */
	private readonly legacyHud = new URLSearchParams(window.location.search).has(
		"legacy-hud",
	);
	/** The last time-to-target estimate, and the clock value it was made at. */
	private etaCache: number | null = null;
	private etaAt = Number.NEGATIVE_INFINITY;
	/** Text geometry from the current glass pass, exposed so the visual probe can
	 * compare the rendered glyphs with the renderer's own placement contract. */
	readonly cockpitPrompt = new TextRaster();
	/**
	 * The course chain as last planned, and what it was planned from.
	 *
	 * `courseRow` owns it; see that method for why a per-frame `planRoute` is
	 * not an option. `chain: null` records a course that did not resolve, so a
	 * corrupt one is searched for once rather than on every frame.
	 */
	private courseChainCache: {
		key: string;
		chain: CourseChain | null;
	} | null = null;
	floorRender: null = null;
	/**
	 * What §3's docking director drew this frame, or `null` when it drew
	 * nothing. The same pattern as `cockpitPrompt`: the record is written by the
	 * draw itself rather than recomputed beside it, so a probe reading it cannot
	 * pass against a director that was never painted.
	 */
	directorRender: DirectorRender | null = null;
	/**
	 * The docking corridor as depth-tested world lines (`docking-tunnel-mesh.ts`).
	 * Written each frame by `presentDirector` before the composer draws.
	 */
	readonly tunnelLines = buildTunnelLines(TUNNEL_RINGS);
	/** `directorState()` for this frame, or `null` where the glass is not
	 *  shown. One evaluation serves the world lines and the overlay. */
	private directorFrame: DirectorState | null = null;
	/** Chase's boresight pip, where it was drawn this frame, or `null` (#607
	 *  D4). Written by the draw, as `directorRender` is. */
	boresightRender: { x: number; y: number } | null = null;
	/** Chase's beams as drawn this frame, one per muzzle in canvas pixels, or
	 *  `null` with no tracer or in the cockpit (#607 D3). */
	beamRender: TracerSegment[] | null = null;
	/** The raider's fire as the last frame drew it: the beam's two ends on the
	 *  overlay, or `null` without a beam, and the rim's strength — so a probe
	 *  knows where to sample the paint. */
	hostileFireRender: {
		beam: {
			from: { x: number; y: number };
			to: { x: number; y: number };
		} | null;
		rim: number;
	} = { beam: null, rim: 0 };
	private derelictMeshes = new Map<
		string,
		{
			root: THREE.Group;
			containers: Map<number, THREE.Mesh>;
			layer: "near" | "far";
		}
	>();
	/**
	 * The canister fade itself, reachable from a measurement.
	 *
	 * On the same admission test as the ray arithmetic above: a pure function
	 * already exported, whose rule an instrument would otherwise restate.
	 * `scripts/measure-canister-drift.mjs` has to run the **old** rule beside
	 * the new one to print a "before", and a hand copy of the arithmetic there
	 * would keep measuring the fade this module used to have on the day this
	 * one changes (sage #355).
	 */
	readonly canisterFade = driftCanister;
	/** One selectable contact per live canister, by canister id (#324). Kept
	 *  beside the canisters rather than searched for in the contact list, which
	 *  only selection and the scanner read. */
	private readonly cargoContacts = new Map<string, DisplayContact>();
	private readonly ejectControl = new EjectControl({
		refused: () => this.leg.ejectRefused,
		setRefused: (row) => {
			this.leg.ejectRefused = row;
		},
		phase: () => this.dock.phase,
		openingActive: () => this.openingActive,
		headTurned: () =>
			this.view === "cockpit" &&
			(this.headLook !== "forward" || !!this.mfd?.headsDown),
		held: () =>
			this.held("fly.eject") || padEjectHeld(this.padFrame, this.padContext()),
		down: () => this.ejectDown(),
		podFitted: () => fitted(this.commander.loadout, ESCAPE_POD),
		permadeath: () => this.permadeath,
		alive: () => !this.dead && isAlive(this.condition),
		hull: () => this.condition.hull,
		hostileDamagePerS: () => this.hostileDamagePerS(),
		refuseDocked: () => {
			this.stationConsoleMessage = EJECT_DOCKED_SENTENCE;
			this.updateCockpit();
		},
		warn: () => {
			this.comms.warningSounded();
			this.consoleNotify("bad");
			this.sayComms(ejectWarningLine(spoken(this.bindings, "fly.eject")));
		},
		dead: () => this.dead,
		gameTime: () => this.world.gameTime,
		now: () => performance.now(),
		launchPod: () => {
			this.dead = true;
			this.clockHeld = true;
			this.leg.lastExit = "escape pod launched";
			void this.onDeath?.("eject");
		},
	});
	get ejectHold(): EjectHold {
		return this.ejectControl.hold;
	}
	set ejectHold(hold: EjectHold) {
		this.ejectControl.hold = hold;
	}
	get ejectCount(): number {
		return this.ejectControl.count;
	}
	get lastEject(): EjectControl["last"] {
		return this.ejectControl.last;
	}
	get ejectWarningDue(): boolean {
		return this.ejectControl.warningDue;
	}
	get ejectWarningsSaid(): number {
		return this.ejectControl.warningsSaid;
	}
	/** The tracer's geometry and pacing, for a probe to read rather than
	 *  restate. The ports are the flown hull's, one per gun (#607). */
	get gunTracer() {
		const glass = this.glassFiredIndices();
		const segments = this.playerBeamFrame(
			Array.from(
				{ length: HULL_SPECS[this.flownHull].hardpoints },
				(_, i) => i,
			),
		);
		return {
			firedPorts: segments
				.filter(({ muzzleIndex }) => glass.includes(muzzleIndex))
				.map(({ from }) => from),
			segments,
			aim: TRACER_AIM,
			holdS: TRACER_HOLD_S,
			soundGapS: SHOT_SOUND_GAP_S,
		};
	}
	/**
	 * The hostile firing cue as drawn this frame, or `null` when no raider is
	 * the selected target. Written by the draw, like `floorRender`.
	 */
	cueRender: {
		tone: FloorTone;
		onTarget: boolean;
		/** The ring's centre on the overlay, or `null` when the edge arrow is
		 *  drawn instead — so a probe samples the paint, not this record. */
		at: { x: number; y: number } | null;
	} | null = null;
	/**
	 * The Core bearing at the live system, in its world frame, or `null` where it
	 * has none. Set by `buildEnvironment` on every system the ship arrives in, so
	 * the haze in the bake and the Core mark on the glass read one value (node
	 * #478). A bearing at infinity, so it moves only on a jump.
	 */
	private coreDir: Vec3 | null = null;
	/** The Core bearing the glass marks, for a probe to aim by. */
	get coreBearingDir(): Vec3 | null {
		return this.coreDir;
	}
	/**
	 * The Core mark as painted this frame (`hud-and-scanner.md` §5.5), or `null`
	 * when it was not drawn — off the glass, behind the camera, or no glass this
	 * frame. Written by the draw, like `cueRender`, so a probe samples the paint
	 * at `at` rather than trusting this record.
	 */
	coreRender: {
		at: { x: number; y: number };
		/** Whether the label won its room from the declutter pass. */
		labelled: boolean;
	} | null = null;
	/**
	 * The selected target's label as painted this frame, or `null` when none was
	 * painted. Written by the draw, like `cueRender`, so a probe reads the mark a
	 * pilot sees rather than re-deriving it (sage #368: a civilian's ON TARGET had
	 * no record at all).
	 *
	 * **`conditionLine` lives here and not on `cueRender`, because it is a fact
	 * about the painted label and not about a hostile's firing cue.** It sat on
	 * `cueRender` while only a raider could be shot at, which is how an ordinary
	 * carrier under fire came to have no record of the line it was not drawing
	 * either. `cueRender`'s `tone` is the duel's — amber, red while the raider
	 * fires — and a civilian has no tone to take, so the one field that could
	 * carry both was carrying one.
	 */
	selectedRender: {
		id: string;
		text: string;
		onTarget: boolean;
		/** The condition line drawn under `text` this frame, or `null`. */
		conditionLine: string | null;
		/**
		 * The point the condition line's baseline was set to this frame, or `null`
		 * when no line was drawn.
		 *
		 * **A record of what was painted is not the painting.** `conditionLine` says
		 * what the game handed the painter; whether ink reached the canvas where a
		 * pilot can read it is only answerable from the canvas. And the one thing a
		 * probe must not be left to guess is *where* — the mark moves with the camera,
		 * and a probe that recomputed the position would be a second projection to
		 * keep in step, while one that restated `TARGET_CONDITION_DX`/`_DY` would
		 * drift the day the label's layout moves. So the frame that draws the line
		 * reports the same coordinates it passed to `fillText`, and
		 * `probe-traffic-engagement.mjs` samples the overlay around those.
		 */
		conditionPaint: { x: number; y: number } | null;
	} | null = null;
	/** What the HUD last displayed, quantised to its own resolution — so a frame
	 *  that would render the same text neither builds nor writes it. */
	private hudKey = "";
	/** Frames drawn since boot. A probe's cheapest proof that the loop runs. */
	frames = 0;

	/**
	 * Explicitly start attribution without coupling its enable/disable cycle to
	 * the panel.
	 *
	 * The dynamic import is the default-route boundary: constructing Game does
	 * not evaluate the sampler module, allocate queries, or change renderer.info.
	 * A later adaptive controller can call this same method without mounting DOM.
	 */
	async enableFrameAttribution(
		mode: FrameAttributionMode = "full",
	): Promise<FrameAttribution | null> {
		// **There is never a second sampler.** Two on one context would each
		// mark every frame into their own ring, and the one the controller reads
		// would not be the one `?perf` prints.
		//
		// **But a `full` request is not satisfied by a `cadence` sampler**, and
		// this line used to say it was: whichever arrived first won. A saved
		// Auto row starts its cadence sampler at boot, before `?perf` mounts, so
		// a player with Auto on got a diagnostic with no GPU timer and no
		// counters — #223's instrument quietly depending on a settings row.
		// Sage found it.
		//
		// So the cadence sampler is **replaced**, which is the word
		// `FrameAttributionMode` already used while the code did otherwise. A
		// full sampler marks frames too, so this costs Auto nothing but its
		// retained periods: the controller reads `this.frameAttribution` on every
		// step and finds the new one there, empty, and primes up from it the way
		// it does after any rung change. The old one is disabled first, which
		// bumps the generation, so a slow import cannot land it back.
		//
		// The other direction is left alone: Auto asking for `cadence` over a
		// running `full` sampler already has its signal.
		const existing = this.frameAttribution;
		if (existing && !(mode === "full" && existing.snapshotMode === "cadence"))
			return existing;
		if (existing) this.disableFrameAttribution();
		if (this.frameAttributionEnable) {
			// **The same rule for a sampler still being built**, and the
			// replacement above missed it. A saved Auto row starts a `cadence`
			// enable at boot whose import may not have resolved when the perf
			// panel asks for `full`, and this line handed that pending promise
			// straight back — so the panel still got a cadence sampler, by a race
			// rather than by order. Sage's second round found it. Waiting for the
			// pending one and asking again lands on the replacement path.
			if (mode !== "full" || this.frameAttributionEnableMode !== "cadence")
				return this.frameAttributionEnable;
			await this.frameAttributionEnable;
			return this.enableFrameAttribution("full");
		}
		const generation = this.frameAttributionGeneration;
		const pending = (async () => {
			const { FrameAttribution } = await import("./frame-attribution");
			if (generation !== this.frameAttributionGeneration) return null;
			// A second caller may have completed while this import was pending.
			if (this.frameAttribution) return this.frameAttribution;
			const attribution = new FrameAttribution({
				mode,
				gl: this.renderer.getContext() as WebGL2RenderingContext,
				contextEvents: this.renderer.domElement,
				rendererFacts: () => ({
					calls: this.renderer.info.render.calls,
					triangles: this.renderer.info.render.triangles,
					programs: this.renderer.info.programs?.length ?? 0,
					geometries: this.renderer.info.memory.geometries,
					textures: this.renderer.info.memory.textures,
					drawingBufferWidth: this.renderer.domElement.width,
					drawingBufferHeight: this.renderer.domElement.height,
					effectivePixelRatio: this.renderer.getPixelRatio(),
					// The rung, never the row: `"auto"` is not a number, and a
					// diagnostic that printed it would be describing the
					// player's choice rather than the frame that was drawn.
					renderScale: this.effectiveRenderScale(),
					composerPassCount: this.composer.passes.filter((pass) => pass.enabled)
						.length,
				}),
			});
			attribution.enable();
			// **Only a `full` sampler takes Three's counters over.** A cadence
			// sampler reports no `renderer.info` figure, and flipping
			// `autoReset` for it would put a default-route side effect on the
			// renderer in exchange for nothing — the sort of thing that is
			// invisible until something else reads a counter and finds it
			// accumulating.
			if (mode === "full") {
				this.rendererInfoAutoReset = this.renderer.info.autoReset;
				this.renderer.info.autoReset = false;
			}
			this.frameAttribution = attribution;
			return attribution;
		})();
		this.frameAttributionEnable = pending;
		this.frameAttributionEnableMode = mode;
		try {
			return await pending;
		} finally {
			if (this.frameAttributionEnable === pending) {
				this.frameAttributionEnable = null;
				this.frameAttributionEnableMode = null;
			}
		}
	}

	/** Stop attribution, delete its query ring, and restore Three's counter mode. */
	disableFrameAttribution(): void {
		this.frameAttributionGeneration++;
		this.frameAttributionEnable = null;
		this.frameAttributionEnableMode = null;
		const attribution = this.frameAttribution;
		if (!attribution) return;
		this.frameAttribution = null;
		if (this.rendererInfoAutoReset !== null) {
			this.renderer.info.autoReset = this.rendererInfoAutoReset;
			this.rendererInfoAutoReset = null;
		}
		attribution.disable();
	}

	/**
	 * Empty the sampler's frame-period ring, for an instrument changing a rung.
	 *
	 * Public because `measure-adaptive-resolution.mjs` needs each row to hold
	 * only its own rung's frames, and its first version believed it had that:
	 * it called `attributionSnapshot()` and `enableFrameAttribution()` under a
	 * comment saying "reprimed first". Neither clears anything — a snapshot is
	 * a read and an enable returns the running sampler — so every row carried
	 * the previous rung's periods, which moves a p95 below about 46 fps and a
	 * median below about 24. Sage found it.
	 */
	reprimeFrameCadence(): void {
		this.frameAttribution?.reprimeCadence();
	}

	/** Probe/diagnostic access to the immutable sampler-owned snapshot. */
	attributionSnapshot(): FrameAttributionSnapshot | null {
		return this.frameAttribution?.snapshot() ?? null;
	}

	/**
	 * The one answer to "what is the drawing buffer multiplied by".
	 *
	 * Every consumer goes through here — `onResize`, which applies it, and the
	 * attribution facts, which report it. **There is no second multiplier**: in
	 * Auto the player's row is `"auto"` and carries no number at all, so the
	 * controller's rung is the only factor there is, and in manual the
	 * controller does not exist. That is deliberate rather than incidental;
	 * `light-rig.ts` records the round in which the perf panel and the settings
	 * screen each applied half of this value, and an adaptive second factor
	 * would be that again with one half invisible in a diff.
	 */
	effectiveRenderScale(): number {
		const chosen = this.settings.value.renderScale;
		if (chosen !== "auto") return chosen;
		return this.adaptive?.scale ?? RENDER_SCALE_LADDER[0];
	}

	/** What Auto is doing, for `?perf` and the settings row. Null in manual. */
	adaptiveDiagnostics(): AdaptiveDiagnostics | null {
		return this.adaptive?.diagnostics ?? null;
	}

	/**
	 * Ask the controller once per frame, and apply a rung it accepts.
	 *
	 * **The resize is the only application path**, which is what keeps one owner
	 * of the drawing buffer: the controller changes a number, `onResize` reads
	 * `effectiveRenderScale` and rebuilds, and every transition — trial, revert
	 * and accept alike — goes through that same line. A trial is a real buffer
	 * change rather than a pretend one; there is no way to learn what a rung
	 * costs except to render at it.
	 *
	 * **A rung change invalidates the cadence**, so the sampler is reprimed on
	 * the controller's say-so. The periods still in the ring were delivered at
	 * the previous rung; left to blend out, a 33 ms history would hold a
	 * freshly-halved frame over the downshift trigger and step it down again.
	 *
	 * ## A display move is compared for, not listened for
	 *
	 * Item 7 of the node asks for a re-prime on a display change. On the
	 * principal's two displays no event carries one: `?perf` reports an
	 * effective pixel ratio of 2.00 on both, so neither `resize` nor the
	 * pixel-ratio media query fires, while the cost per pixel changes by 2.02x.
	 *
	 * **This comment used to conclude that re-measurement would recover it, and
	 * that was wrong.** `refreshFloorMs` only goes down and only `prime` resets
	 * it, so once the 120 Hz laptop set it to 8.33 ms the 60 Hz external's
	 * vsync-pinned 16.67 ms frames never read as capped again and the 44-second
	 * recovery came back. Sage caught it.
	 *
	 * So the screen's geometry is compared on every step — a handful of property
	 * reads — and a change primes. `displaySignature` says what is compared and
	 * what has not been verified.
	 */
	/**
	 * Throw away what Auto has measured, keeping the rung it is on.
	 *
	 * Both halves have to be primed or neither is: the controller holds the
	 * curve and the sampler holds the periods, and clearing one leaves the other
	 * answering about a world that is gone. The rung itself is kept — dropping
	 * to 100% on every window drag would give the player a stutter per pixel of
	 * mouse movement, and the rung that was right a moment ago is still the best
	 * guess available.
	 */
	private primeAdaptive(reason: string): void {
		this.adaptive?.prime(reason);
		this.frameAttribution?.reprimeCadence();
	}

	private stepAdaptiveResolution(): void {
		const controller = this.adaptive;
		const attribution = this.frameAttribution;
		if (!controller || !attribution) return;
		const display = displaySignature(window.screen, window.devicePixelRatio);
		// `null` is the first step after Auto starts, which has nothing to
		// compare against and nothing measured to throw away.
		if (this.adaptiveDisplay !== null && display !== this.adaptiveDisplay)
			this.primeAdaptive("display changed");
		this.adaptiveDisplay = display;
		// `cadence()`, not `snapshot().cadence`: see the accessor for what the
		// full snapshot cost once a frame.
		const cadence = attribution.cadence();
		const decision = controller.step({
			nowMs: performance.now(),
			periodMedianMs: cadence.medianMs,
			minPeriodMs: cadence.minPeriodMs,
			sampleCount: cadence.sampleCount,
			hidden: document.visibilityState === "hidden",
		});
		if (decision.transition === "none") return;
		if (decision.reprime) attribution.reprimeCadence();
		this.onResize();
	}

	/**
	 * Start or stop Auto to match the row, and tell the sampler what it needs.
	 *
	 * Auto needs a frame period on the **default route**, where #223's build
	 * contract item 6 forbids issuing timer queries — so it asks for a
	 * `"cadence"` sampler, which allocates no query ring at all. `?perf` asks
	 * for a `"full"` one; whichever arrives first wins, and the second caller
	 * gets the sampler that exists rather than a second one, because two
	 * samplers on one context would each mark every frame into their own ring.
	 */
	private async applyResolutionMode(): Promise<void> {
		const auto = this.settings.value.renderScale === "auto";
		if (!auto) {
			this.adaptive = null;
			return;
		}
		if (this.adaptive) return;
		// A new controller has measured nothing, so it has no display to compare
		// against. Left over from a previous Auto session, the old signature
		// would prime the new controller on its first step for a move that
		// happened while it did not exist.
		this.adaptiveDisplay = null;
		this.adaptive = new AdaptiveResolution({
			// Start from the rung the player last had applied rather than from
			// the top: switching to Auto over a planet would otherwise jump to
			// 100%, stutter, and climb back down through every rung.
			initialScale: nearestRung(this.appliedRenderScale),
		});
		await this.enableFrameAttribution("cadence");
	}

	/**
	 * The unit scheme, reachable from the handle — the whole module, not a copy.
	 *
	 * A probe that restated `HANDOFF_KM` would assert against its own copy, and
	 * the failure that produces is a **false red**: change the module to 5e3 and
	 * the probe still places the ship at 9,990 km expecting the near layer, gets
	 * far, and reports a bug in a renderer that is behaving correctly.
	 *
	 * The namespace rather than a hand-picked literal, because a literal is a
	 * second list to maintain: the first version named five constants, and a probe
	 * wanting `FAR_FAR_UNITS` would have had to edit the renderer to get it.
	 *
	 * The cost of that choice, stated so it is a decision rather than an
	 * accident: **adding an export to `units.ts` widens this page's public
	 * surface.** Everything that module exports — `layerFor` today, whatever is
	 * added later — becomes reachable through `window.__seelite`. That is
	 * acceptable while `units.ts` is a leaf of constants and one pure function;
	 * the day it gains something that should not be reachable from a page, this
	 * goes back to a named list.
	 *
	 * The trade is worth naming: a probe reading the constant cannot notice the
	 * constant being *wrong*. That belongs to the headless tests over the scheme's
	 * own arithmetic — `tests/headless.test.ts` and `sim.test.ts`'s float32 budget.
	 */
	readonly units = units;

	/** #5's assist cap, reachable from the handle for the same reason the unit
	 *  scheme is: a probe that restated it would assert against its own copy and
	 *  go falsely red the day the flight model retunes it. */
	readonly assistCapKms = ASSIST_CAP_KMS;

	/** `station-visuals.md` §5's fixture names per role, on the handle for the
	 *  same reason: `probe-station-visuals.mjs` asserts a floor per fixture, and
	 *  a probe holding its own copy would stay green the day §5 gains one. */
	readonly specFixtures = SPEC_FIXTURE_NAMES;
	/** And an authored station's, where they differ (node #818). */
	readonly authoredFixtures = AUTHORED_FIXTURE_NAMES;

	/** `persistent-world-state.md` §2's composite key, for the same reason. The
	 *  docking probe built `${systemIndex}:${localCarrierId}` itself, which is a
	 *  second implementation of a structure the spec owns. */
	readonly carrierKey = carrierKey;

	/**
	 * Which hull is flying, and what that means — the roster's own figures, not a
	 * probe's copy of them.
	 *
	 * On the handle because `?hull=` makes the answer a runtime question for the
	 * first time (#181): a capture or a probe that assumed the courier would be
	 * measuring whichever hull the URL happened to name, and would report a
	 * sluggish approach as a regression.
	 */
	get playerHull() {
		return {
			id: this.flownHull,
			variant: HULL_SPECS[this.flownHull].variant,
			spec: HULL_SPECS[this.flownHull],
			massT: this.flownShipMassT,
			performance: this.flownPerformance,
		};
	}

	/** #14's shell, on the handle for the same reason: `probe-arrival.mjs` states
	 *  its bound as a fraction of this rather than as its own 1.05. */
	readonly surfaceMargin = SURFACE_MARGIN;

	/** #30's host standoff, likewise — the probe reports the stop against this
	 *  rather than restating 5 km. */
	readonly hostClearanceKm = HOST_CLEARANCE_KM;

	/** Probe-callable ray arithmetic, kept apart from the constant handles: a
	 *  constant can be diffed and versioned, exported arithmetic cannot. */
	readonly rayMath: ProbeRayMath = { closestApproachKm };

	/** §4's spin range, reachable from the handle for the same reason: the spin
	 *  probe drives a station to both ends of it, and a probe that restated
	 *  0.6 and 3.0 would assert against its own copy. */
	readonly spinRange = SPIN_RPM_RANGE;

	/**
	 * §6's clearance range, on the handle for the same reason the spin range is.
	 *
	 * Note that this is **not** `cruiseParams.vicinityKm`, which the vicinity
	 * dial moves: that one is #14's approach clamp, a tuning knob for how cruise
	 * arrives. This one is the gameplay range at which a station will answer a
	 * clearance request, and `docking.md` §6 keeps the two apart by name so that
	 * retuning the arrival does not silently retune the protocol.
	 */
	readonly dockingVicinityKm = VICINITY_KM;

	/**
	 * §3's tolerances, reachable from the handle — and **only** the tolerances.
	 *
	 * §9.2's probes assert against the gate and the two angles, and a probe
	 * holding its own copy of 0.10 km/s or 35° goes falsely red the day §11.4's
	 * "most likely to move" numbers move. What they do *not* need is
	 * `attemptEntry`, `repel` or `requestClearance`, and the first version of
	 * this line published the whole module and put all three on the page. The
	 * `units` namespace is exposed whole because it is a leaf of constants; this
	 * module has state-mutating entry points, so it gets a named subset.
	 *
	 * Frozen, so a probe cannot write one and then measure against its own
	 * value while reporting that it read the renderer's.
	 */
	/** §3's approach range, on the handle for the same reason the tolerances are:
	 *  a probe that restated it would go falsely red the day it is retuned. */
	readonly directorRangeKm = DIRECTOR_RANGE_KM;
	/** The widest reading §5's floor strip can take, so a probe measuring the
	 *  fit drives the run the layout was solved for rather than a copy of it. */
	get floorWidest() {
		// A getter, because the capacity is the flown hull's (#554) and a
		// restored save can replace the hull after construction.
		return flightFloorWidest(
			this.chargeCapacityAu,
			CHARGE_REGEN_AU_PER_S,
			SPOOL_S,
		);
	}
	/** The widest reading §8.3's course row can take, on the handle for the same
	 *  reason `floorWidest` is: a probe measuring the fit drives the run the
	 *  layout was solved for rather than a copy of it. */
	readonly courseWidest = courseCueWidest();
	/** The wind-up, so a probe driving the strip to its widest reading asks the
	 *  sim how long a spool is rather than assuming one. */
	readonly spoolSeconds = SPOOL_S;

	/** Where the flying glass ends, as a fraction of the frame — on the handle so
	 *  a probe measuring the clip reads the renderer's line, not its own. */
	readonly glassBottomFraction = GLASS_BOTTOM_FRACTION;

	/** `collision.md` §3's law, on the handle for the tolerances' reason: a
	 *  probe that restated a figure would go falsely red when it is retuned. */
	readonly collisionLaw = Object.freeze({
		V_SCRAPE_KMS,
		RESTITUTION,
		SEPARATION_KM,
		impactDamage,
	});

	/**
	 * Steps flown starting inside a solid body, and the last body that was
	 * (`collision.md` §4.3). The ghost rule leaves such a ship flying through
	 * that body with no damage and no push-out, by design; this is where a
	 * placement that put a ship inside shows rather than passing silently.
	 * Not a pilot's line (#447): a probe's and a reader's.
	 */
	collisionGhostSteps = 0;
	lastCollisionGhost: string | null = null;

	/**
	 * Impacts this flight has made, and the last one: what was met, how fast it
	 * closed, what it cost (`collision.md` §3, node #663). An impact otherwise
	 * shows only as a change in condition and velocity (§8), and one under
	 * `V_SCRAPE` costs nothing — so a probe asserting that a run met nothing
	 * reads this rather than the pools. Not a pilot's line (#447).
	 */
	collisionImpacts = 0;
	lastCollisionImpact: {
		bodyId: string;
		closingKms: number;
		damage: number;
		resting: boolean;
	} | null = null;

	/** Where the camera is in sim space this frame — what `collision.md`
	 *  §9.2.3 holds outside a surface on the frame of impact. */
	get cameraSimPos(): Vec3 {
		return this.cameraPos();
	}

	readonly dockingTolerances = Object.freeze({
		V_GATE_KMS,
		AXIS_TOLERANCE_DEG,
		ROLL_TOLERANCE_DEG,
		// **`UNDOCK_CLEAR_KM` retired with #77.** It shipped in #68 as an
		// anti-latch measure and said so in its own docstring — `dockedAt` was
		// set and never cleared, and leaving was never designed. §12.2 designed
		// it, so the tripwire is gone and `dockPhase` is what a probe reads.
		TRAVERSAL_SECONDS_NEAR,
		TRAVERSAL_SECONDS_DEEP,
	});

	/**
	 * §6's protocol state, one per station, created on first contact.
	 *
	 * Keyed by station id and held on the game rather than on the `Station`
	 * record, because a station record is generated from the seed and a grant is
	 * something the player did — the same split `station.ts` makes for the
	 * market's stock deficit.
	 */
	private readonly dockingStates = new Map<string, DockingState>();

	/**
	 * §6.1's injected slot occupancy, per station.
	 *
	 * Rebuilt from deterministic Traffic projections at 10 Hz and augmented by
	 * player reservations. It remains writable so controlled probes can force the
	 * queued branch through the same allocator the game uses.
	 */
	readonly berthOccupancy = new Map<string, ReadonlySet<string>>();

	/** The player and Traffic berth holds at one station (§13.2). */
	private occupiedAt(id: string): ReadonlySet<string> {
		const traffic = this.berthOccupancy.get(id) ?? EMPTY_BERTHS;
		const playerBerth = this.dockingStates.get(id)?.berthId;
		if (!playerBerth || traffic.has(playerBerth)) return traffic;
		return new Set([...traffic, playerBerth]);
	}

	private trafficAuthorityReady(): boolean {
		return (
			Number.isFinite(this.trafficTick) &&
			this.trafficWarmIndex >= this.trafficCandidates().length &&
			// **The carriers Traffic draws, not the roster** (civilian-combat H1,
			// H3b). A destroyed carrier has no route, so against the roster a kill
			// left authority "warming" until the replacement completed, and every
			// lane request in the system was refused for half an hour. A diverted
			// one is on the other side of that line: it holds a route Traffic has
			// to answer, and it never asks for a lane. So the equality is over who
			// is drawn, and a strike must not be able to close the lanes behind it.
			this.trafficRoutes.length ===
				this.flyingTraffic().length + this.divertedTraffic().length
		);
	}

	/**
	 * The player ship's condition (`ship-condition.ts`, #324): fore and aft
	 * shields, hull, energy and laser heat, stepped every frame.
	 *
	 * Three writers: `step` advances it, `resetFlightToStart` refills it, and
	 * `takeDamage` is the only place damage lands — so every source of damage
	 * cancels what damage cancels. The one exception is `?combat=1`: the rig
	 * still damages its own balance model, never this condition, and cancels
	 * nothing, until #324 (d) moves it onto this module.
	 *
	 * **Shields recover and hull does not.** A failed dock at the gate lands
	 * inside a full fore shield, so it costs a few seconds of lowered shields
	 * and nothing that lasts — the principal's ruling on #324 (2026-09-14),
	 * recorded in `docking.md` §10. Hull damage stays until something repairs
	 * it, and nothing does yet. **Not saved**, as before #324, so a reload
	 * refills the whole condition.
	 */
	condition: ShipCondition = this.flownFullCondition();

	/** Whether the fuel scoop filled the tank on the last step (#932): the
	 *  glass's `SCOOPING` line reads it. `step` is its one writer. */
	scooping = false;

	/**
	 * §12's dock state machine — arriving, docked, launching, or flying.
	 *
	 * One session rather than a `dockedAt` string, because §12 creates three
	 * states and a nullable id can only express one of them. The old field is
	 * kept as a derived getter below: everything that asked "is the ship docked
	 * at this station" still gets the same answer, and nothing has to learn the
	 * new vocabulary to keep working.
	 */
	dock: DockSession = newDockSession();

	/** Which station the ship is **docked** at, or `null` — the arrival and the
	 *  launch are not it (§12.3's three states are distinct). */
	get dockedAt(): string | null {
		return this.dock.phase === "docked" ? this.dock.stationId : null;
	}

	/** §12.3's row, for anything that needs to know which state the ship is in
	 *  rather than only whether it is parked. */
	get dockPhase(): DockPhase {
		return this.dock.phase;
	}

	/**
	 * Put the ship back in flight without flying a launch.
	 *
	 * **For the probe tier, which teleports.** A run that places the ship
	 * somewhere new has to end whatever session the run before it left, and
	 * while the phase is not `flying` `step` runs the arrival and ignores every
	 * input — so a probe that skipped this would fly nothing at all. It exists
	 * as a method rather than as a `g.dock = { … }` literal in the probe because
	 * that tier is not typechecked: a field added to `DockSession` would leave
	 * the probe seeding a malformed session and its rows green against a state
	 * the game never produces.
	 *
	 * Not a launch, and nothing in the game calls it: §12.2's launch is the only
	 * way a *player* leaves.
	 */
	resetDock() {
		this.dock = newDockSession();
	}

	/**
	 * Whether the ship carries §7's 1,000 Cr computer: whether the commander
	 * owns one (`DOCKING_COMPUTER`, sold on the Equipment tab).
	 *
	 * **A new ship has none, on the principal's ruling (#408, 2026-09-25).** It
	 * shipped fitted while no screen sold it, and this comment said then that
	 * the default made §7.1's early-game skill gate easy to never meet — the
	 * first thing anyone flew was the autopilot. The Equipment tab sells it now,
	 * so it is bought, and a new pilot docks by hand.
	 */
	get hasDockingComputer(): boolean {
		return fitted(this.commander.loadout, DOCKING_COMPUTER);
	}

	/**
	 * Whether the computer is flying, why it last let go, and the phase its
	 * next step is fed (#596). Engaged and disengaged only through its own
	 * pair, so no engage can leave an old refusal standing.
	 */
	readonly dockingComputer = new DockingComputer();

	/** The name it is filed under in the equipment table, on the handle so a
	 *  probe naming it does not restate the string. */
	readonly dockingComputerName = DOCKING_COMPUTER;

	/**
	 * The last crossing of an aperture plane, whatever it did.
	 *
	 * Held for the HUD node and read by the probes: §9.2's mis-rolled and
	 * hull-face runs both assert on the *outcome* of a crossing, and a probe
	 * that had to infer one from the ship's position afterwards would be
	 * measuring the repel rather than the verdict.
	 */
	lastEntry: EntryOutcome | null = null;

	/**
	 * The pose the renderer is mirroring for one station, at the current clock.
	 *
	 * Reachable from the handle for the same reason the unit scheme is: the
	 * spin probe has to know which way a station's aperture faces to view it
	 * face-on, and a probe that derived the axis itself would be asserting its
	 * own copy of the rule rather than the renderer's. It reads sim, never the
	 * scene graph (`docking.md` §4.1).
	 */
	poseOfStation(id: string) {
		return stationPose(this.world.system, id, this.world.gameTime);
	}

	/**
	 * Redraw one body as a class it is not, or restore it.
	 *
	 * **Display-only, and for one question a probe cannot otherwise ask**: does
	 * the surface class decide the pixels? Comparing two *different* bodies
	 * cannot answer it, because the seed decorates within a class and two gas
	 * giants differ about as much as a giant and a moon — so a build that drew
	 * every body with one seed-parameterised shader would look exactly as varied.
	 * Drawing the **same** body under each class holds the seed, the lighting,
	 * the camera and the geometry still, and leaves the class as the only thing
	 * that changed.
	 *
	 * Nothing in the game calls this, and the appearance on the body is
	 * untouched — `sim.ts` still owns what a body *is*, and this only swaps what
	 * is drawn for it. Passing `null` puts the generated class back.
	 */
	redrawBodyAs(id: string, surface: SurfaceClass | null) {
		const body = this.world.system.byId.get(id);
		if (!body?.appearance) return false;
		const old = this.bodyVisuals.get(id);
		if (!old) return false;
		const layer = this.layers.get(id) ?? "far";
		old.group.removeFromParent();
		old.dispose();
		const visual = buildBodyVisual(
			surface ? { ...body.appearance, surface } : body.appearance,
			surfaceSphere(layer),
			this.bodyVisualOptions(),
		);
		visual.group.name = id;
		this.bodyVisuals.set(id, visual);
		this.meshes.set(id, visual.group);
		// Through `setLayer`, so the new group is scaled and parented by the one
		// rule that does it — a hand-placed group would be the second copy of the
		// scale assignment `setLayer`'s own docstring warns about.
		this.setLayer(body, layer);
		return true;
	}

	/**
	 * What #59's surface pass is currently drawing for one body.
	 *
	 * The same handle `visualOfStation` is, and for the same reason: a probe has
	 * to know which class a body is being drawn as, and a probe that recomputed
	 * it would be asserting its own copy of the rule rather than what is on
	 * screen.
	 *
	 * `sunDir` is reported too, but as **state and not as verification**. An
	 * earlier probe read it back and compared it to the same body-to-star
	 * formula the render loop had just used, which confirmed an assignment
	 * rather than a render — a shader ignoring the uniform would have passed. The
	 * claim is checked on pixels now, from the night side; this stays because it
	 * is what a failure looks like when you go to explain one.
	 *
	 * `undefined` for a station, which is drawn by `station-mesh.ts` and has no
	 * surface class. Throwing would make a probe that walks every body have to
	 * know the taxonomy.
	 */
	visualOfBody(id: string) {
		const visual = this.bodyVisuals.get(id);
		if (!visual) return undefined;
		const sun = visual.uniforms.sunDir.value as THREE.Vector3;
		return {
			surface: visual.surface,
			// A copy: the renderer writes through this vector every frame, and a
			// probe holding the live one would read whatever the next frame put
			// there rather than what it measured.
			sunDir: { x: sun.x, y: sun.y, z: sun.z },
		};
	}

	/**
	 * The cost of one rendered frame, with the display's cadence taken out.
	 *
	 * A mean of `requestAnimationFrame` deltas cannot report anything faster
	 * than the refresh interval, so on a 60 Hz display it bottoms out at 16.7 ms
	 * whatever the shaders cost — a measure of the monitor, not of the work.
	 * This renders back to back outside that cadence instead.
	 *
	 * **The fence is a `readPixels`, not `finish()`.** `gl.finish()` is
	 * specified to block until the queue drains, but through a headless
	 * browser's GPU queue it returns immediately, and the loop then measures the
	 * time to *enqueue* the frame, which is approximately zero. `readPixels` has
	 * to hand back real bytes, so it cannot return before the frame has been
	 * rasterised. The same finding `planet-prototype.ts` records: `finish()`
	 * reported 0.0 ms against an observed 76.9 ms cadence for the same scene.
	 *
	 * `render(0)` and not `render(dt)`: a frame budget is about how long a frame
	 * takes to draw, and advancing the world between samples would move the
	 * bodies out from under the measurement.
	 */
	measureRenderMs(samples = 20): number {
		const gl = this.renderer.getContext();
		const fence = new Uint8Array(4);
		const sync = () =>
			gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, fence);
		// One warm-up, so shader compilation and buffer upload are not charged to
		// the first sample.
		this.render(0);
		sync();
		const started = performance.now();
		for (let i = 0; i < samples; i++) {
			this.render(0);
			// Per iteration rather than once at the end: the driver is free to
			// pipeline a batch of identical frames, and a single trailing fence
			// would measure the last one plus whatever overlapped.
			sync();
		}
		return (performance.now() - started) / samples;
	}

	/**
	 * What #36's visual pass is currently drawing for one station.
	 *
	 * A snapshot of the handle the render loop writes, for the same reason
	 * `poseOfStation` exists: `probe-station-visuals.mjs` has to know which
	 * detail band a station is in and how bright its strobes are at this clock,
	 * and a probe that recomputed either would be asserting its own copy of the
	 * rule. `detail` is the level the renderer settled on, not the level the band
	 * arithmetic would return from scratch — the band is directional, so those are
	 * different questions and this one is the one that is on screen.
	 *
	 * The snapshot itself is `station-mesh.ts`'s, not assembled here: reading
	 * `fixture.material.emissiveIntensity` from the game shell made this depend
	 * on how a fixture stores its drive.
	 */
	visualOfStation(id: string) {
		const station = this.stationVisuals.get(id);
		return station ? stationVisualSnapshot(station) : null;
	}

	/** Whether a station is drawn from an approved model (node #818), for the
	 *  probes that report rather than gate what such a station never had to
	 *  pass. One predicate, so a renamed marker cannot flip one probe alone. */
	isAuthoredStationId(id: string): boolean {
		const station = this.stationVisuals.get(id);
		return !!station && isAuthoredStation(station.root);
	}

	/**
	 * The shields themselves, in build order — mouth first, then the interior
	 * one on a slot.
	 *
	 * **The list `station-mesh.ts` collected**, not one a caller re-derives by
	 * traversing for a name. A probe measuring one shield against the other
	 * needs to say *which*, and two spellings of "which objects are the shields"
	 * is one that goes quietly green the day the name moves.
	 */
	nameplatesOfStation(id: string): THREE.Mesh[] {
		return this.stationVisuals.get(id)?.nameplates ?? [];
	}

	/**
	 * A new game, or a loaded one.
	 *
	 * **The load is a constructor arm rather than a method**, and that is
	 * `resetWorldToStart`'s argument applied: `Game` builds its world exactly
	 * once — `makeWorld`, or `makeWorldAtSystem` for a boot that named a system
	 * — and holds per-system caches deliberately never invalidated on that basis
	 * — the baked `environmentMap`, the `interiors` berth catalogue. A `load()`
	 * that swapped `this.world` mid-session would be the world rebuild that
	 * comment rules out.
	 *
	 * `atSystem` is `?system=` (#432): a new game *elsewhere*. It has nowhere to
	 * go on the load arm — a save names its own system — and `planBoot` keeps the
	 * two apart by writing nothing for a pinned boot. That is another module's
	 * promise and this is where it is relied on, so the pair is refused here too
	 * rather than answered by quietly discarding one of them: a constructor that
	 * accepts a request and drops half of it is a state the type allows and no
	 * caller can see.
	 */
	constructor(
		seed: number,
		save: SaveEnvelope | null = null,
		atSystem: number | null = null,
		postcard: PostcardRecipe | null = null,
	) {
		if (save !== null && atSystem !== null)
			throw new Error(
				`Game: a save names its own system, so ${atSystem} has nowhere to go — boot at a named system writes no save to load`,
			);
		// A recipe names its own place and carries no Commander, so it takes
		// neither of the other two — for the reason above: a request half
		// dropped is a state no caller can see.
		if (postcard !== null && (save !== null || atSystem !== null))
			throw new Error(
				"Game: a postcard names its own place and is not a save, so it boots alone",
			);
		this.postcardViewer = postcard !== null;
		if (postcard) {
			// **The seeded baseline at the recipe's moment, and nothing else**
			// (#406). A fresh persistent world, not a save's: the place is the
			// generator's, so a sender's stock deficits, strikes and discoveries
			// cannot reach it — the recipe does not carry them and this arm
			// could not use them if it did. No `visit` either: nothing here is
			// ever written, and a visited flag is a Commander's record.
			this.world = restoreWorld(
				postcard.seed,
				postcard.galaxy,
				postcard.system,
				postcard.timeS,
			);
			this.commerceWorld = newPersistentWorld(postcard.seed);
			const [x, y, z] = postcard.pos;
			this.world.ship.pos = v3(x, y, z);
			this.world.ship.vel = v3();
			const [qx, qy, qz, qw] = postcard.orientation;
			// **As the link spelled it, not renormalised** (node #691): the parse
			// already holds its norm within 1e-5 of one, which no frame can see,
			// and a renormalise moves the components by enough to spell back a
			// different last digit — so `rebuiltFragment` would differ from the
			// link it was opened on. `postcardRecipe` says why it divides only
			// past that.
			this.orientation.set(qx, qy, qz, qw);
			this.restoredAttitude = true;
			this.composePostcard(postcard);
		} else if (save) {
			// `restoreWorld` rather than `makeWorld` plus a jump: `jumpWorldTo`
			// throws across a galaxy boundary on purpose, so a save taken in
			// galaxy 3 is unreachable that way.
			this.world = restoreWorld(
				save.world.seed,
				save.commander.galaxyIndex,
				save.commander.systemIndex,
				save.world.gameTime,
			);
			this.commerceWorld = save.world;
			this.commander = save.commander.state;
			this.requests = save.commander.requests;
			this.sweepReadings = save.commander.sweepReadings;
			this.chargeAu = save.commander.chargeAu;
			this.permadeath = save.commander.permadeath;
			this.firstDay = save.commander.firstDay;
			this.scoopNotice = save.commander.scoopNotice;
			this.musicFirsts = save.commander.musicFirsts;
			this.ladders = save.commander.ladders;
			this.txSeq = save.commander.txSeq;
			// Explicit, though a restore builds a fresh `Game` and it is empty
			// already: a death reloads the page into the last dock's commander,
			// and credit earned before it must not ride into the dock it restores
			// (D7).
			this.ladderPending = emptyPending();
			// Always restore flight state from the save, even when `dockedAt`
			// is set: `restoreDockedAt` overrides pos/vel on success, and its
			// D2 fallback leaves the ship beside the station, but if it fails
			// at an early guard (station absent after a generator change) the
			// ship needs a valid position rather than the constructor's default.
			{
				const f = save.commander.flight;
				this.world.ship.pos = v3(f.pos[0], f.pos[1], f.pos[2]);
				this.world.ship.vel = v3(f.vel[0], f.vel[1], f.vel[2]);
				this.orientation.set(
					f.orientation[0],
					f.orientation[1],
					f.orientation[2],
					f.orientation[3],
				);
				// **A save taken in cruise resumes at rest in normal flight, at
				// the position it was taken at.** The leg is lost; the place is
				// not.
				//
				// This was `regime = f.regime` plus the throttle and the leg's
				// start time, and the probe's in-flight arm showed the ship
				// coming back in normal flight at zero anyway — because a leg is
				// none of those three. `stepCruise` reads the target, the
				// detour and `cruiseSpeedKms`, which are leg state this record
				// does not carry; with them at their defaults the first frame
				// disengages and `exitVelocity` writes the ship to a stop. So
				// the arm was restoring something that could not survive one
				// step, and reporting success.
				//
				// Carrying them is a real design question rather than four more
				// fields — a resumed leg re-enters a guard sweep against bodies
				// that have moved, and #30's rules are written for a leg that
				// was engaged from where the ship is. It is charted, not
				// guessed at here. And a saved cruise **velocity** must not be
				// restored under any arm: it is the cruise law's, up to ~10⁶×
				// combat speed, and handing it to normal flight is a ship that
				// cannot be flown.
				if (f.regime === "cruise") {
					this.world.ship.vel = v3();
					this.leg.regime = "normal";
					this.leg.throttle = 0;
				} else {
					this.leg.regime = f.regime;
					this.leg.throttle = f.throttle;
					// A save taken tumbling resumes tumbling (`flight-model.md`
					// §3.9): angular momentum is state, as velocity is. A cruise
					// leg is nose-locked and resumes at rest, rates and all.
					this.leg.rates = {
						pitch: f.rates[0],
						yaw: f.rates[1],
						roll: f.rates[2],
					};
				}
				this.restoredAttitude = true;
			}
		} else {
			// A named system is the same new game at another star (#432), and the
			// `visit` below reads the record off the world rather than off
			// `startSystem`, so the visited flag lands on the system the ship is
			// actually in — which is the half that would have quietly been a lie.
			this.world =
				atSystem === null ? makeWorld(seed) : makeWorldAtSystem(seed, atSystem);
			this.commerceWorld = newPersistentWorld(seed);
			// §7's visited flag for the system a new game starts in. Recorded
			// here rather than only on arrival, so the set is "everywhere the
			// ship has been" rather than "everywhere it has jumped to" (#187).
			this.commerceWorld = visit(
				this.commerceWorld,
				this.world.system.record.galaxy,
				this.world.system.record.index,
			);
			// #183 D9's seed, applied to a new game: the start system is not a
			// first arrival the pilot earned. The first dock is, wherever it is.
			this.ladders = seededLadderRecord(
				this.world.system.record.galaxy,
				this.world.system.record.index,
				null,
			);
		}
		// #557's ruling, built by #584: one effective hull before anything
		// hull-dependent is built. The save's own hull is not touched to agree
		// with the URL; the URL is reported instead.
		const boot = bootHull(ASKED_HULL, save ? save.commander.state.hull : null);
		if (boot.warning) console.warn(boot.warning);
		this.flownHull = boot.hull;
		this.condition = this.flownFullCondition();
		this.observeCurrentSystemRelay();
		for (const _body of this.world.system.bodies)
			this.scannerContactBuffer.push({} as ScannerContact);
		this.updateLocalFrameBody();
		// **Not on a restored attitude.** A loaded commander is pointed where
		// they were pointed; facing the star would be the boot overwriting the
		// one field of `flight` that is hardest to notice being wrong, because
		// a ship facing a star looks exactly like a ship that was.
		if (!this.restoredAttitude) this.faceTheStar();

		this.renderer = new THREE.WebGLRenderer({
			// **`false`, and that is the honest setting** (#200). This flag
			// configures the *default* framebuffer, which this game never draws
			// into: every frame lands in the composer's targets and reaches the
			// screen as a full-screen blit of an already-resolved texture. It was
			// `true` from the first frame this game drew and it smoothed nothing —
			// it only reserved a multisampled back buffer nobody rendered to.
			// `output-stage.ts` owns the antialiasing that works.
			antialias: false,
			powerPreference: "high-performance",
		});
		this.renderer.setSize(window.innerWidth, window.innerHeight);
		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
		// The composer is given the same ratio in `onResize`, which is called
		// once during boot so the two can never be set in only one place.
		this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
		this.renderer.toneMappingExposure = 1.0;
		// The passes below manage their own clearing — the composite depends on
		// depth surviving between two of them and being dropped between two
		// others, which an automatic clear would undo.
		this.renderer.autoClear = false;
		// **#201's shadow map, and it is enabled here rather than in
		// `applyQuality`.** `WebGLRenderer.shadowMap.enabled` is a program key:
		// flipping it recompiles every material in the frame, which is a stall
		// the player would feel on a settings change. The gate is on the *light*
		// instead — `sun.castShadow` — so low pays a boolean per frame and not a
		// recompile, and the map is simply never rendered.
		//
		// `PCFSoftShadowMap` because the alternative at this map size is a hard
		// stair-stepped edge on a hull's own self-shadow, which reads as a
		// texture artefact rather than as a shadow.
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
		document.body.appendChild(this.renderer.domElement);

		const aspect = window.innerWidth / window.innerHeight;
		// One field of view across all three, and that is load-bearing rather than
		// tidy: the layers composite into one image, so a body's projected size
		// has to agree across the seam it crosses.
		const fov = COCKPIT_FOV_DEG.normal;
		// Its far plane just clears the star sphere; the layer writes no depth
		// anyway, so the numbers only have to bracket the geometry.
		this.backdropCamera = new THREE.PerspectiveCamera(
			fov,
			aspect,
			0.1,
			BACKDROP_RADIUS * 2,
		);
		// Both planes come from `units.ts`, which says where they come from: the
		// near one has to admit a body that has not yet crossed `HANDOFF_KM`, and
		// the far one is set by the widest orbit the generator can produce.
		this.farCamera = new THREE.PerspectiveCamera(
			fov,
			aspect,
			FAR_NEAR_UNITS,
			FAR_FAR_UNITS,
		);
		this.approachCamera = new THREE.PerspectiveCamera(
			fov,
			aspect,
			APPROACH_NEAR_UNITS,
			APPROACH_FAR_UNITS,
		);
		this.nearCamera = new THREE.PerspectiveCamera(
			fov,
			aspect,
			NEAR_NEAR_KM,
			NEAR_FAR_KM,
		);
		this.cabinCamera = new THREE.PerspectiveCamera(
			fov,
			aspect,
			CABIN_NEAR_KM,
			CABIN_FAR_KM,
		);

		this.buildBackdrop();
		this.buildBodies();
		this.buildFields();
		// Construct before buildLights applies the stored quality. The composer
		// adds it in its original position below; Low is off from frame one.
		this.bloomPass = new UnrealBloomPass(
			bloomResolution(),
			EXPOSURE.bloom.strength,
			EXPOSURE.bloom.radius,
			EXPOSURE.bloom.threshold,
		);
		this.buildLights();
		this.buildShip();
		this.buildCockpit();
		// THROWAWAY #48, opt-in and self-contained: the rig allocates its own
		// scene objects, so normal flight builds none of them (#61).
		//
		// **The loop control is an inline literal, and that is the third attempt.**
		// It stops the frame loop, so a production page must have no path to it —
		// and `private` is erased at runtime while this instance is published
		// whole as `window.__seelite`, so *neither* a field nor a method is
		// private in the sense that matters. Round 1 made it
		// `private readonly probeLoopControl = {...}`, reachable as
		// `__seelite.probeLoopControl`. Round 2 made it `private loopControl()`,
		// reachable as `__seelite.loopControl()` — the same hole moved onto the
		// prototype, and the check written to catch it scanned only own
		// properties, so it passed green over the regression it existed for.
		//
		// Built here, the closures are captured by the rig and by nothing else:
		// with no rig there is no reference, and there is no member of `Game` —
		// own or inherited — that is one or returns one. `probe-boot.mjs` walks
		// the prototype chain to assert exactly that.
		this.combatRig =
			new URLSearchParams(window.location.search).get("combat") === "1"
				? new CombatPrototypeRig(
						this.nearScene,
						{
							freeze: () => {
								if (this.animationFrame) {
									cancelAnimationFrame(this.animationFrame);
									this.animationFrame = 0;
								}
							},
							resume: () => {
								if (!this.animationFrame) this.animate();
							},
						},
						this.world.ship,
						// After `faceTheStar` above, and the rig's constructor says why:
						// read before the boot facing this is the identity nose.
						this.nose(),
						this.world.seed,
					)
				: null;
		this.warp = warpField(this.world.seed);
		if (this.combatRig) this.registerContact(this.combatRig.contact);
		this.nearScene.add(this.warp.object);
		this.nearScene.add(this.killExplosions.object);
		// Something is selected on frame one. §6 makes selection a convenience
		// rather than a rail, but a cruise panel with an empty target field on
		// boot reads as broken, and the nearest station is what a ship at the
		// arrival point is there to reach.
		this.selectBootTarget();
		this.refreshScannerContacts();

		// **The composer is handed its own target, and that is what carries the
		// antialiasing** (#200). The renderer's own `antialias` flag configures
		// the *default* framebuffer, which this game never draws into: every
		// frame lands in the composer's targets and reaches the screen as a blit
		// of an already-resolved texture. It was `true` for years and smoothed
		// nothing, which is why it is `false` above. `output-stage.ts` owns the
		// antialiasing that works.
		this.composer = new EffectComposer(
			this.renderer,
			composerTarget(this.renderer, this.settings.value.antialias),
		);
		// Back to front. The first pass clears colour; the third clears *depth*
		// only, so the near layer cannot be occluded by a planet 3 AU away that
		// the far layer drew at 1/100,000 scale. The second clears nothing,
		// because the background wrote no depth for it to fight with.
		const backdropPass = new RenderPass(
			this.backdropScene,
			this.backdropCamera,
		);
		backdropPass.clear = true;
		const farPass = new RenderPass(this.farScene, this.farCamera);
		farPass.clear = false;
		// **Depth, though — and that is `resolveDepthBuffer: false`'s companion**
		// (#200). This used to inherit the backdrop's depth buffer, which was
		// safe because the backdrop writes none. With the depth resolve off,
		// three invalidates the multisampled framebuffer's depth after every
		// `render`, so what this pass would inherit is undefined rather than
		// empty. Clearing it is free — there was nothing in it to keep — and it
		// is what makes the two changes one change.
		farPass.clearDepth = true;
		const approachPass = new RenderPass(
			this.approachScene,
			this.approachCamera,
		);
		approachPass.clear = false;
		approachPass.clearDepth = true;
		const nearPass = new RenderPass(this.nearScene, this.nearCamera);
		nearPass.clear = false;
		nearPass.clearDepth = true;
		this.composer.addPass(backdropPass);
		this.composer.addPass(farPass);
		this.composer.addPass(approachPass);
		// #532's transition, **between the approach layer and the near one**: it
		// reads the sky and the bodies composited so far and draws the tunnel over
		// them, and the near pass then draws the hull over it and the cabin's
		// pass the cabin (#651), so the tunnel is outside the canopy. `witchspace-pass.ts` says why. Disabled
		// until a jump, and the composer skips a disabled pass without a swap.
		this.witchspacePass = new WitchspacePass(this.settings.value.quality);
		this.composer.addPass(this.witchspacePass);
		this.composer.addPass(nearPass);
		// **Node #806: the cockpit's laser beams, after the world and before the
		// cabin.** The cabin pass draws over every pixel a fitting covers and
		// leaves the rest, so a beam drawn here is hidden by the dash and the
		// canopy struts and seen through the canopy. On the overlay it was drawn
		// over them. Disabled on any frame with no beam.
		this.composer.addPass(this.beamLayer.pass);
		// **#651's pass: the cabin, after every world layer, over cleared depth.**
		// The cabin is authored at about a hundred times life size and a berth
		// cell is 58 m across, so drawn in the near layer the bay's structure
		// stood inside it. Clearing depth here is what makes that impossible:
		// nothing of the world is in the buffer the cabin is tested against, so
		// every pixel the cabin covers is the cabin's. Disabled on any frame that
		// does not draw the cabin, so chase pays nothing for it.
		this.cabinPass = new RenderPass(this.cabinScene, this.cabinCamera);
		this.cabinPass.clear = false;
		this.cabinPass.clearDepth = true;
		this.composer.addPass(this.cabinPass);
		// **#201's ambient occlusion, after the near and cabin passes and before
		// the bloom.**
		//
		// Between them and not after, because bloom reads luminance: AO applied
		// afterwards would darken a contact the halo had already been computed
		// from, and the halo would go on glowing out of a crevice that is now
		// dark. Before the near pass is not an option either — there is nothing
		// to occlude yet.
		//
		// **It is scoped to one scene by construction, which is what answers
		// the node's worry about `clearDepth`.** `GTAOPass` does not read the
		// composite's depth at all: it renders its *own* normal-and-depth buffer
		// from the scene and camera it holds, so the depth it samples is that
		// scene's whether or not any pass cleared anything. Since #651 `render`
		// hands it the cabin's scene on a frame that draws the cabin and the near
		// layer's otherwise — the principal's ruling that the AO follows the
		// view. The fallback to `SAOPass` the node allowed for is not needed
		// and is not taken. Where the near layer drew nothing the depth is the
		// far plane and the AO shader discards, leaving the far layer's planets
		// exactly as the near pass composited them.
		//
		// Sized at a fraction of the drawing buffer, like bloom and for a reason
		// that was measured rather than assumed — `OCCLUSION.ao.resolutionScale`
		// carries the table. The short of it: at the full buffer this pass alone
		// is 2.9x the whole rest of the frame, and halving it is a 3.1x saving.
		// **That brings this pass inside #201's one-to-two-millisecond estimate
		// and it does not bring the pair inside it**: with the shadow map beside
		// it the two cost 2.32–2.46 ms against a 1.85–2.03 ms frame.
		// `settings.ts` carries the table and the open question.
		this.gtaoPass = new GTAOPass(
			this.nearScene,
			this.nearCamera,
			...aoResolution(this.renderer.getPixelRatio()).toArray(),
		);
		this.gtaoPass.blendIntensity = OCCLUSION.ao.blendIntensity;
		this.gtaoPass.updateGtaoMaterial({
			radius: OCCLUSION.ao.radius,
			distanceExponent: OCCLUSION.ao.distanceExponent,
			thickness: OCCLUSION.ao.thicknessKm,
			scale: OCCLUSION.ao.scale,
			samples: OCCLUSION.ao.samples,
			screenSpaceRadius: OCCLUSION.ao.screenSpaceRadius,
		});
		// **Three's own visibility override, replaced.** The pass renders its
		// G-buffer over everything visible in the scene with
		// `MeshNormalMaterial`, which writes depth for materials that do not —
		// and the canopy is one, so the occlusion of a sheet of glass was
		// landing on the sky behind it. `occlusion-mesh.ts` owns the rule and
		// the figures; the short of it is that the two passes now see the same
		// surfaces, because a thing that casts no shadow occludes nothing.
		//
		// Replaced on the instance rather than subclassed: three calls these two
		// as methods on itself, `_visibilityCache` is the map it hands back to
		// `restoreVisibility`, and a subclass would exist to hold two functions.
		const pass = this.gtaoPass as unknown as {
			scene: THREE.Scene;
			_visibilityCache: Map<THREE.Object3D, boolean>;
			overrideVisibility(): void;
			restoreVisibility(): void;
		};
		//
		// **And the shadow map is pinned across it, which is a frame the pass was
		// paying twice.** `GTAOPass.renderOverride` is a full
		// `WebGLRenderer.render` of the near scene with a normal material — so
		// three re-rendered the whole 2048² depth map, every caster in it, for a
		// G-buffer that samples no shadow at all. `shadowMap.autoUpdate` off for
		// the duration is the standard way to say "the map you have is current",
		// and these two hooks are the natural place because they already bracket
		// exactly that render.
		pass.overrideVisibility = () => {
			this.shadowAutoUpdate = this.renderer.shadowMap.autoUpdate;
			this.renderer.shadowMap.autoUpdate = false;
			hideNonOccluders(pass.scene, pass._visibilityCache);
		};
		pass.restoreVisibility = () => {
			restoreVisibility(pass._visibilityCache);
			this.renderer.shadowMap.autoUpdate = this.shadowAutoUpdate;
		};
		this.composer.addPass(this.gtaoPass);
		// **The stored choice, applied once both passes exist to apply it to.**
		//
		// The settings subscription fires on a *difference*, so nothing reruns
		// the gate on a page that simply loads with a stored preference — the
		// same line `output-stage.ts` records for the dither. #201 needed it
		// twice over: `applyQuality` runs from `buildEnvironment`, which is
		// inside `buildLights`, and at that moment neither the shadow-casting
		// sun nor this pass exists, so `setOcclusion` guarded both fields and
		// returned. `Pass.enabled` then defaults to `true` and
		// `DirectionalLight.castShadow` is set a few lines later, so a player who
		// had chosen `low` and come back got both passes anyway until they
		// touched the setting.
		//
		// This is the last of the two constructions, so one call here covers
		// both. `probe-occlusion.mjs`'s cold-boot row is the check, and it goes
		// red on this line alone being removed.
		this.setOcclusion();
		// Kept as a field so `perf-panel.ts` can switch it live. A full-screen
		// multi-pass blur at up to 2x device pixel ratio is a fixed cost every
		// frame whatever is on screen, so it is the first thing to price against
		// a shader that is only expensive when a body fills the view.
		this.composer.addPass(this.bloomPass);
		// Kept as a field for the same reason `bloomPass` is: the vignette is set
		// per frame from the view, and the dither has a control arm a probe
		// switches. #200.
		this.outputPass = new SeeliteOutputPass();
		// **The stored choice, applied here and not only on change.** The
		// subscription below fires on a *difference*, and `applied` starts at the
		// loaded settings — so a player who turned the dither off and came back
		// got it on again, silently, until they toggled it twice. The samples and
		// the vignette do not need this line and it is worth saying why: the
		// composer is constructed from `antialias` a few lines above, and the
		// frame loop reads `vignette` on every frame beside the view.
		this.outputPass.setDither(this.settings.value.dither === "on");
		this.composer.addPass(this.outputPass);

		this.overlay = document.getElementById("overlay") as HTMLCanvasElement;
		this.overlayCtx = this.overlay.getContext("2d") as CanvasRenderingContext2D;
		// Sized **here** as well as on resize: a canvas that has never seen a
		// resize event keeps its 300x150 default, and every marker lands inside
		// that box in the top-left corner while the CSS stretches nothing.
		this.sizeOverlay();
		this.hud = document.getElementById("hud") as HTMLElement;
		registerFittingPreview();
		if (!this.postcardViewer) {
			void import("./courier-deck/index")
				.then(async ({ CourierDeck, loadDeck }) => {
					const dashboard = await loadDeck();
					this.cabinScene.add(dashboard.mesh);
					this.cabinPlanetshine?.bind(dashboard.mesh, isDeckFinish);
					this.mfd = new CourierDeck(
						dashboard,
						(page) => {
							if (page?.left) this.leftTab = page.left;
							if (page?.right) this.rightTab = page.right;
							if (!page) this.setHeadLook("forward");
							else this.setHeadLook(page.left ? "left" : "right");
						},
						(id) => this.command(id),
						(id) => this.selectNavigationTarget(id),
					);
				})
				.catch((error) =>
					console.warn("Using the original Courier instruments", error),
				);
		}
		this.liveCockpit = new LiveCockpit({
			/**
			 * A `Controls` row opens the rebind modal on it (#381 S4).
			 *
			 * **The first of the command's triggers**, which is the one the row
			 * prints first and the one a player pointing at that row means. A
			 * command with several — `view.reference` is `?` and `F1` — needs a
			 * way to say which, and that is a screen question #370 owns; a
			 * modal that guessed differently from the row would move a trigger
			 * the player was not looking at.
			 */
			onRebindRow: (command) => {
				const row = this.bindings.find((b) => b.command === command);
				if (!row) return;
				if (!commandById(row.command).rebindable) return;
				this.captureModal?.open(row.command, row.trigger);
			},
			/**
			 * #369 D12's bootstrap: the tab's door to settings, which is not a
			 * binding and so cannot be lost by rebinding one.
			 */
			onControlsAction: (action) => {
				// A `switch` over the union that ends in `never`, so a third door
				// is a compile error here rather than a click that does nothing.
				// The first version claimed that without the `default` that
				// makes it true, and a third member compiled and fell through
				// (sage round 3 on #498).
				switch (action) {
					case SETTINGS_ACTION:
						this.settingsPanel?.open();
						return;
					case COMMANDER_ACTION:
						this.commanderOverlay?.open();
						return;
					default: {
						const unhandled: never = action;
						throw new Error(`no route for the Controls door ${unhandled}`);
					}
				}
			},
			onRightTab: (tab) => {
				// A tab picked by hand moves what `?` will restore (#372).
				this.controlsRestoreTab = restoreOnTabPick(
					this.rightTab,
					tab,
					this.controlsRestoreTab,
				);
				this.rightTab = tab;
				this.consolePress(true);
				this.updateCockpit();
			},
			onLeftTab: (tab) => {
				if (this.courierDeckActive && tab === "Galaxy Map") {
					this.mfd!.openPage("right", "Galaxy Map");
					return;
				}
				this.leftTab = tab;
				this.consolePress(true);
				this.updateCockpit();
			},
			onSweep: () => {
				this.startSystemSweep();
				this.consolePress(true);
				this.updateCockpit();
			},
			onNavFilter: (filter, source) => {
				// A chip is a press; a character typed into the query is not, so
				// a search does not click once per key (#546, sage rounds 1 and 3).
				if (source === "chip") this.consolePress(true);
				this.navFilter = filter;
				// Widening the filter re-admits rows whose estimate was computed
				// earlier in this interval and then never touched again. Cheaper
				// to drop the whole map on a filter change — which is a keystroke,
				// not a frame — than to key every entry by its tick.
				this.navEtaCache.clear();
				this.updateCockpit();
			},
			onSelectTarget: (id) => {
				this.selectNavigationTarget(id);
			},
			onStationTab: (tab) => {
				if (tab === "Refinery" && this.stationConsoleTab !== "Refinery")
					this.refineryView = "submit";
				this.stationConsoleTab = tab;
				// A refusal is about the press that earned it, so **any** tab
				// press retires it (#443) — including a press on the tab
				// already showing, which is a pilot clearing the screen.
				this.clearStationRefusal();
				this.consolePress(true);
				this.updateCockpit();
			},
			onRequestAction: (action, id) =>
				this.consolePress(this.actOnRequest(action, id)),
			onRefineryAction: (action) => this.refinery.action(action),
			onRefineryCollect: (product) => void this.refinery.collect(product),
			onRefineryGood: (good) => this.refinery.chooseGood(good),
			onRefineryTonnes: (tonnes) => this.refinery.setTonnes(tonnes),
			onStationAction: (type, name) => {
				this.outfittingCandidate = "";
				if (type === "buy-module") {
					try {
						const payload = JSON.parse(name);
						if (typeof payload.slot !== "string") return;
						this.consolePress(
							this.transactStation({
								type,
								slot: payload.slot,
								module: parseModule(payload.module),
							}),
						);
					} catch {
						this.consolePress(false);
					}
					return;
				}
				if (type === "remove-module" || type === "buy-missiles") {
					this.consolePress(this.transactStation({ type, slot: name }));
					return;
				}
				if (type === "buy-hull") {
					// The row carries a hull id; one the roster does not sell is a
					// tampered press, and it buys nothing.
					const hull = purchasableHullNamed(name);
					if (hull) this.consolePress(this.transactStation({ type, hull }));
					return;
				}
				if (type === "fit-recovered" || type === "sell-recovered") {
					if (type === "fit-recovered" && name.startsWith("{")) {
						try {
							const payload = JSON.parse(name);
							if (
								typeof payload.slot !== "string" ||
								!Number.isInteger(payload.index)
							)
								return;
							this.consolePress(
								this.transactStation({
									type,
									slot: payload.slot,
									index: payload.index,
								}),
							);
						} catch {
							this.consolePress(false);
						}
						return;
					}
					this.consolePress(
						this.transactStation({ type, index: Number(name) }),
					);
					return;
				}
				const action: StationAction =
					type === "buy-fuel"
						? { type }
						: type === "buy-equipment"
							? { type, equipment: name }
							: { type, commodity: name };
				this.consolePress(this.transactStation(action));
			},
			onOutfittingSelect: (kind, name) => this.selectOutfitting(kind, name),
			onConsolePress: () => void this.dismissRungNotice(),
			// A refused press holds the launch, and the hold is on the console, so
			// both outcomes repaint (#314).
			onLaunch: () => {
				this.consolePress(this.launch());
				this.updateCockpit();
			},
			onCancelLaunch: () => {
				this.cancelLaunch();
				this.consolePress(true);
				this.updateCockpit();
			},
			onHover: () => this.consoleFocus("hover"),
			onChartHost: (host) => this.setChartHost(host),
		});
		// The tab prints the layout in force from the first frame, not from the
		// first rebind: a stored layout that loaded, or a notice saying one did
		// not, is the whole of what the player has to go on.
		this.refreshNotices();
		this.publishControls();
		window.addEventListener("resize", () => {
			// A different window size is a different number of pixels, so every
			// period in the ring and every point on the curve was measured
			// against a frame that no longer exists.
			this.primeAdaptive("resized");
			this.onResize();
		});
		// A resolution setting is a change to the drawing buffer, so it lands the
		// same way a window resize does.
		//
		// Which key changed is tracked here rather than asked of the store,
		// because the store deliberately publishes the whole settings object and
		// refuses a no-op set. Without the comparison a lighting change would
		// resize the drawing buffer to the size it already is — a reallocation on
		// the frame the player flipped a switch to *look* at something.
		let applied = this.settings.value;
		// The five volume rows (#542 D2), at boot and on every change. The engine
		// holds a level before it has a context, so this needs no gesture.
		for (const bus of BUSES) this.audio.setLevel(bus, applied[VOLUME_KEY[bus]]);
		// #604: the natural voice, when the row or `?voices=neural` wants it.
		// Every line speaks in the formant voice until it is ready.
		useNeuralVoice(this.neural);
		// The voices of this system's stations are prepared first (O1),
		// read afresh before every line, so a jump reorders the preparation.
		prewarmFirst(() =>
			stationVoices(
				this.world.system.record.seed,
				this.world.system.bodies
					.filter((b) => b.kind === "station")
					.map((b) => b.id),
			),
		);
		this.neural.onChange = (s) => {
			if (s.kind === "ready" && VOICE_ARMS.comms) {
				void prepareMachineLines(this.nextRatingLines());
				void prewarmNeural();
			}
		};
		if (neuralWanted(applied.voice, VOICE_ARMS.engine))
			void this.neural.start();
		this.settings.subscribe((next) => {
			if (next.cockpitFov !== applied.cockpitFov) this.applyViewFov();
			if (next.voice !== applied.voice && VOICE_ARMS.engine === "setting")
				this.applyVoice(next.voice);
			for (const bus of BUSES) {
				const key = VOLUME_KEY[bus];
				if (next[key] !== applied[key]) this.audio.setLevel(bus, next[key]);
			}
			if (next.renderScale !== applied.renderScale) {
				// Leaving Auto is synchronous: the player's number is already
				// in hand, and only *entering* needs the sampler that
				// `applyResolutionMode` awaits.
				if (next.renderScale !== "auto") this.adaptive = null;
				void this.applyResolutionMode();
				this.onResize();
			}
			if (next.quality !== applied.quality) this.applyQuality();
			// #200's three rows. The sample count reallocates both composer
			// buffers, so it is guarded by the same comparison and for the same
			// reason as the resolution. The vignette needs no line here at all:
			// the frame loop reads it from the settings on every frame, because
			// it already reads the view there.
			if (next.antialias !== applied.antialias) this.setComposerSamples();
			if (next.dither !== applied.dither)
				this.outputPass.setDither(next.dither === "on");
			// #201's occlusion, on its own row. `setOcclusion` re-reads **both**
			// terms from their owners rather than taking the one that changed, so
			// this call rewrites `castShadow` from the lighting row on its way
			// past. In the idle state that makes an occlusion toggle bring an
			// idled shadow back — a cross-row effect, measured and printed by
			// `probe-occlusion.mjs` and owned by node #233 along with the
			// unreachable restore behind it.
			if (next.ao !== applied.ao) this.setOcclusion();
			applied = next;
		});
		/**
		 * A display change is not always a resize.
		 *
		 * Dragging the window from a retina panel to an external one can leave
		 * the window the same CSS size while `devicePixelRatio` goes from 2 to
		 * 1, and no `resize` fires. A resolution media query does fire, and
		 * re-arms itself because the query it watches is the ratio it just
		 * left.
		 */
		const watchRatio = () => {
			const q = window.matchMedia(
				`(resolution: ${window.devicePixelRatio}dppx)`,
			);
			const once = () => {
				q.removeEventListener("change", once);
				this.primeAdaptive("pixel ratio changed");
				this.onResize();
				this.combatRig?.onResize();
				watchRatio();
			};
			q.addEventListener("change", once);
		};
		watchRatio();
		// Once at boot, so the renderer and the composer cannot be given a ratio
		// in only one place.
		this.onResize();
		// A hidden tab is already a non-action inside the controller; this is
		// the other half, which is that the frame period spanning the absence is
		// not a frame period at all. Its first mark on return is separated from
		// its last by however long the person was away.
		document.addEventListener("visibilitychange", () => {
			if (document.visibilityState === "visible")
				this.primeAdaptive("tab restored");
		});
		this.renderer.domElement.addEventListener("webglcontextrestored", () =>
			this.primeAdaptive("context restored"),
		);
		// The saved row may already say `"auto"`, and nothing else starts it:
		// the subscription above only fires on a change.
		void this.applyResolutionMode();
		// **A postcard viewer takes no input and runs no loop** (#406). Every
		// listener below reaches something a viewer must not touch — a key can
		// open the settings screen, whose rows write `localStorage`, or rebind a
		// layout — so none is installed, rather than each being taught to
		// refuse. The frames it shows are drawn on demand by
		// `capturePostcardFrame`. The one cabin readout posed here is the throttle
		// fill, at rest: the mesh is built full, and the instruments no loop will
		// paint are left dark, since a recipe carries none of what they read.
		if (this.postcardViewer) {
			this.poseThrottleFill();
			return;
		}
		this.commsGlass = mountCommsGlass(this.overlay, (row) =>
			this.comms.choose(row),
		);
		window.addEventListener("keydown", (e) => this.onKey(e, true));
		window.addEventListener("keyup", (e) => this.onKey(e, false));
		// Capture phase, so it hears a release a screen stops there (sage
		// round 6): the Postcard screen stops every keyup in capture, and a
		// spent eject let go of under it would otherwise stay down for good.
		// A listener on the window sees the event whatever a listener beside it
		// does, short of `stopImmediatePropagation`, which nothing here calls.
		window.addEventListener("keyup", (e) => this.releasePhysicalKey(e), true);
		clearOnFocusLoss(this.keys, window, document);
		clearOnMetaRelease(this.keys, window);
		// A secondary click switches views even when the flight canvas holds the pointer.
		const cockpitPointer = (e: MouseEvent) =>
			this.courierDeckActive &&
			e.target instanceof Element &&
			(e.target === this.renderer.domElement ||
				!!e.target.closest("#mfd-frame,#mfd-ui,#live-cockpit")) &&
			!e.target.closest("input,textarea,[contenteditable]") &&
			["flight", "console"].includes(this.readPadContext());
		window.addEventListener("contextmenu", (e) => {
			if (cockpitPointer(e)) e.preventDefault();
		});
		window.addEventListener(
			"pointerdown",
			(e) => {
				if (e.button !== 2 || !cockpitPointer(e)) return;
				e.preventDefault();
				this.mouseFiring = false;
				if (this.mfd!.side || this.mfd!.headsDown) this.mfd!.open(null);
				else this.mfd!.toggleRadar();
			},
			true,
		);
		document.addEventListener("pointerlockchange", () => {
			if (!this.canvasHoldsLock()) this.mouseFiring = false;
		});
		this.renderer.domElement.addEventListener("pointerdown", (e) => {
			// A press made where the mouse is suspended is not a pull of the trigger,
			// and it does not become one when the head comes back with the button
			// still down (#378, sage round 1): the next press is what fires.
			if (
				e.button === 0 &&
				this.courierDeckActive &&
				(!this.canvasHoldsLock() || this.consoleIsDrawn())
			) {
				this.mouseFiring = false;
				return;
			}
			if (
				e.button === 1 &&
				!this.photoMode &&
				this.canvasHoldsLock() &&
				contextFliesShip(this.padContext())
			) {
				e.preventDefault();
				this.command("comms.talk");
			}
			if (e.button === 0 && !this.photoMode)
				this.mouseFiring = mouseFireHeld(
					true,
					this.padContext(),
					this.consoleDrawnThisFrame,
				);
		});
		window.addEventListener("pointerup", (e) => {
			if (e.button === 0) this.mouseFiring = false;
		});
		// A window that loses focus never sees the release, and a trigger stuck
		// down survives the tab switch.
		window.addEventListener("blur", () => {
			this.mouseFiring = false;
			this.ejectControl.loseFocus();
		});
		window.addEventListener("focus", () => this.ejectControl.regainFocus());
		// **A key unlocks the sound as well as a click**, because #283's pad
		// notice tells the player so: "press any key or click once to enable
		// sound". Only the pointer path existed, so a player who did what the
		// line said got no context and no second notice — the once-only flag was
		// already spent. Sage found it, round 4. A touch unlocks on its release
		// (node #550): which events the browser honours, and why the listeners
		// stay until the unlock works, are `audio-unlock.ts`'s. A gamepad button
		// is none of them.
		this.openSoundNow = armAudioUnlock(
			window,
			() => {
				const resumed = this.audio.ensure();
				// `silent` is the context's own state, so this asks whether the
				// unlock happened rather than whether it was attempted — now, or
				// once the `resume()` this input started has settled.
				if (!this.audio.silent) return true;
				return resumed ? resumed.then(() => !this.audio.silent) : false;
			},
			() => {
				const ctx = this.audio.context;
				const bus = this.audio.musicInput;
				// A failed load is kept in `music.errors` and is final for this
				// session: the listeners are gone once this runs, so nothing here
				// attaches again. Whether a later `attach` retries is #547's and
				// #548's to decide.
				if (ctx && bus) this.music.attach(ctx, bus).catch(() => {});
				// The comms lines, rendered in idle time before one is needed (#600).
				if (VOICE_ARMS.comms) prewarmComms();
			},
		);
		// Pointer lock on click, Escape to release — the browser's own contract,
		// and the only way to get relative mouse deltas that do not stop at the
		// edge of the window. Keyboard steering stays live throughout, so a
		// player who never clicks can still fly.
		//
		// **And only where the mouse flies the ship** (#371): `pointerLockMove`'s
		// answer, asked of the surface read afresh rather than through the cached
		// one, because a click can land in the same frame that drew the console it
		// was aimed at and the cached answer is the frame's.
		this.renderer.domElement.addEventListener("click", () => {
			// #535: nobody flies during the opening, and a locked pointer could not
			// reach its SKIP control.
			if (this.openingActive) return;
			const consoleDrawn = this.consoleIsDrawn();
			if (
				pointerLockMove(
					this.readPadContext(consoleDrawn),
					consoleDrawn,
					this.canvasHoldsLock(),
				) !== "take"
			)
				return;
			requestLock(this.renderer.domElement);
		});
		window.addEventListener("mousemove", (e) => {
			if (!this.canvasHoldsLock()) return;
			this.mouseDx += e.movementX;
			this.mouseDy += e.movementY;
		});
		this.renderer.domElement.addEventListener(
			"wheel",
			(e) => {
				if (!this.photoMode) {
					this.walkCommsByWheel(e);
					return;
				}
				if (!contextFliesShip(this.readPadContext())) return;
				e.preventDefault();
				const pixels =
					e.deltaY *
					(e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
				this.leg.chaseOrbit = zoomOrbit(this.leg.chaseOrbit, pixels);
			},
			{ passive: false },
		);

		// #207's three relief programs per class, compiled before the first frame
		// and **after the composer**, which is what makes them the variants the
		// game will actually use (sage, PR #254).
		this.prewarmReliefPrograms();
		void this.prewarmShipyardPrograms();

		this.updatePhotoNotice();
		this.animate();
	}

	/**
	 * Point the ship inward on a new game.
	 *
	 * The arrival bearing is drawn from the system's own stream and points
	 * *outward* — 1 AU from the star, in an arbitrary direction. A ship left at
	 * the identity quaternion there is looking at whatever the bearing happens to
	 * face, which most of the time is empty sky, and the first thing a player sees
	 * of a newly generated system is nothing in it.
	 *
	 * Normalised in float64 before Three sees it: the ship's position is ~1.5·10⁸
	 * km and a `Vector3` is float32, so handing it the raw coordinates would
	 * quantise the direction before it was a direction. The magnitude is what does
	 * not survive float32, and normalising is exactly the operation that discards
	 * it.
	 */
	private faceTheStar() {
		const d = length(this.world.ship.pos);
		if (d === 0) return;
		this.face(scale(this.world.ship.pos, -1 / d));
	}

	readonly armedFireGroup = new ArmedFireGroup();

	get fireGroups() {
		return fireGroups(this.commander.loadout, this.commander.hull);
	}

	cycleFireGroup() {
		this.armedFireGroup.cycle(this.fireGroups);
		this.leg.scanHold = beginScanHold();
		this.updateCockpit();
	}

	private scanTrigger() {
		return {
			armed: this.armedFireGroup.current(this.fireGroups)?.kind === "scanner",
			held: this.leg.regime !== "cruise" && this.triggerHeld(),
		};
	}

	private laserTriggerHeld(): boolean {
		return (
			this.armedFireGroup.firesLaser(this.fireGroups) && this.triggerHeld()
		);
	}

	/**
	 * Point the nose at the selected target.
	 *
	 * A **prototype aid**, and worth saying so plainly: §6 makes cruise free —
	 * you point anywhere and go — and an aiming key is one step from the
	 * target-locked cruise the spec rejected. It is here because the
	 * judgement this node is collecting is about *pacing*, and hand-aiming a
	 * 20-metre nose at a 50 km sphere an AU away is a different skill that would
	 * dominate every measurement. Whether the shipped game offers an aiming
	 * assist is a HUD question, and #11 owns the screen it would live on.
	 *
	 * **Placed in one frame, and no key calls it any more**: `F` flies
	 * `beginFaceTurn` through the vents. This stays for the probes that need
	 * the nose on a target now.
	 */
	faceTarget() {
		this.leg.faceTurnId = null;
		const want = this.targetDirection();
		if (want) this.face(want);
	}

	/** The unit vector from the ship to the selected target, or `null` with
	 *  no target or none to point at. One aim point for the placement and the
	 *  turn. */
	private targetDirection(): Vec3 | null {
		const target = this.targetBody();
		if (!target) return null;
		const to = sub(target.pos, this.world.ship.pos);
		const d = length(to);
		return d > 0 ? scale(to, 1 / d) : null;
	}

	/**
	 * `F`: turn the nose onto the selected target **through the attitude
	 * vents**, as the docking computer turns it (#619) — the hull eases into
	 * the turn and out of it, and the plumes and the sound show it. It used to
	 * place the attitude in one frame, which read as the ship jumping.
	 *
	 * `faceTarget` above stays the placement: a probe that needs the nose on a
	 * target needs it now, not after a turn of several seconds.
	 */
	beginFaceTurn() {
		if (!this.targetId || this.dockingComputer.engaged) return;
		this.leg.faceTurnId = this.targetId;
	}

	/**
	 * The stick for this frame of `F`'s turn (`noseTurnStick`), or `null`
	 * when none is flying. It lets go once the nose is on, and the moment the
	 * pilot turns the ship, the target changes, or a cruise guidance takes the
	 * nose (`stepDetour` places it every frame). Only in cruise: a guidance is
	 * set on the engage, and `F` then `J` turns the ship through the spool.
	 */
	private stepFaceTurn(dt: number, pilotTurns: boolean): Angular | null {
		if (!this.leg.faceTurnId) return null;
		const want = this.targetDirection();
		const stick =
			want && !this.faceTurnCancelled(pilotTurns)
				? noseTurnStick(
						{ nose: this.nose(), up: this.shipUp() },
						want,
						this.leg.rates,
						this.flownPerformance,
						dt,
					)
				: null;
		if (!stick) this.leg.faceTurnId = null;
		return stick;
	}

	/** Whether something other than the turn has taken the nose this frame. */
	private faceTurnCancelled(pilotTurns: boolean): boolean {
		if (pilotTurns) return true; // the pilot has the stick
		if (this.targetId !== this.leg.faceTurnId) return true; // a new target
		if (this.dockedAt) return true;
		// A cruise guidance places the nose every frame, but only in cruise.
		return (
			this.leg.regime === "cruise" &&
			!!(this.leg.detour || this.leg.cruiseTrackId)
		);
	}

	/**
	 * Point the nose straight out from a body, along the radial.
	 *
	 * The move a player makes when a planet has stopped them and they want to be
	 * anywhere else — and, since #30, one cruise honours: the surface guard fires
	 * on crossing *inward*, so a ship pointed away from the body it is beside is
	 * not stopped by it. `probe-arrival.mjs` flies exactly this to check that the
	 * release is real in the browser and not only in the sweep.
	 *
	 * **Probe affordance, not an input path.** No key is bound to it. It is here
	 * so the manoeuvre has one spelling rather than a probe's own — not as
	 * encapsulation, which it would not buy: `probe-arrival.mjs` writes
	 * `world.ship.pos` directly two lines later, and a handle that hands out the
	 * world is not protecting the orientation.
	 */
	faceAway(bodyId: string) {
		const body = this.world.system.byId.get(bodyId);
		if (!body) return;
		const out = sub(this.world.ship.pos, body.pos);
		const d = length(out);
		if (d === 0) return;
		this.face(scale(out, 1 / d));
	}

	/**
	 * Aim the ship down a sim-space unit vector.
	 *
	 * Normalised by the caller in float64 before Three sees it: sim positions run
	 * to 10⁸ km and a `Vector3` is float32, so handing it raw coordinates would
	 * quantise the direction before it was a direction. The magnitude is what
	 * does not survive float32, and normalising is exactly the operation that
	 * discards it.
	 */
	private face(unit: Vec3) {
		this.orientation.setFromRotationMatrix(
			new THREE.Matrix4().lookAt(
				new THREE.Vector3(0, 0, 0),
				new THREE.Vector3(unit.x, unit.y, unit.z),
				new THREE.Vector3(0, 1, 0),
			),
		);
	}

	/**
	 * The sky, as two point layers on one material.
	 *
	 * The faint population is built once, from the world seed, and never
	 * rebuilt: it is a texture and it does not know where the player is. The
	 * derived layer is rebuilt on every arrival by {@link rebuildDerivedSky},
	 * which is the whole reason there are two of them — see `backdrop.ts`.
	 */
	private buildBackdrop() {
		this.starMaterial = new THREE.ShaderMaterial({
			uniforms: {
				uPixelScale: {
					value: this.renderer.domElement.height * STAR_PIXEL_SCALE,
				},
				uCorePx: { value: this.canvasStarCorePx() },
				// #537's cruise light shift: zero is the untouched sky.
				uBeta: { value: 0 },
				uHeading: { value: new THREE.Vector3(0, 0, -1) },
			},
			vertexShader: /* glsl */ `
				attribute float aSize;
				attribute vec3 aColor;
				uniform float uPixelScale;
				uniform float uCorePx;
				varying vec3 vColor;
				varying float vIntensity;
				varying float vCoreFrac;
				varying float vHalo;
				${LIGHT_SHIFT_GLSL}
				${STAR_POINT_GLSL}
				void main() {
					vec3 color = aColor;
					float size = aSize;
					// At rest this is the expression the sky used before #537. The
					// shift's own path regroups the multiply, and the idle sky has
					// no reason to pay for that in its rounding.
					vec4 view = modelViewMatrix * vec4(position, 1.0);
					if (uBeta > 0.0) {
						// #537: the cruise light shift, in the scene's frame about
						// the ship's heading.
						vec4 world = modelMatrix * vec4(position, 1.0);
						shiftStar(world.xyz, modelMatrix[3].xyz, color, size);
						view = viewMatrix * world;
					}
					vColor = color;
					// #719: the rule is STAR_POINT_GLSL from backdrop.ts, shared with
					// starPoint there and tested against it. The light the old disc
					// delivered, (size × scale)², goes into a fixed core, and what
					// the core cannot hold into a small halo.
					vIntensity = starIntensity(size * uPixelScale, uCorePx);
					// No distance attenuation: the sphere is re-centred on the camera
					// every frame, so every star is exactly BACKDROP_RADIUS away and
					// attenuating by depth would only add rounding. The margin round
					// the core keeps its falloff from being cut square.
					float spritePx = starSpritePx(vIntensity, uCorePx);
					vCoreFrac = starCoreFrac(uCorePx, spritePx);
					vHalo = starHalo(vIntensity);
					gl_PointSize = spritePx;
					gl_Position = projectionMatrix * view;
				}
			`,
			fragmentShader: /* glsl */ `
				varying vec3 vColor;
				varying float vIntensity;
				varying float vCoreFrac;
				varying float vHalo;
				void main() {
					// A tight Gaussian core of fixed pixel size, and for the bright
					// tail a soft halo across the rest of the sprite. gl_PointCoord
					// runs 0..1, so r is 0 at the centre and 1 at the edge.
					float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
					float rc = r / vCoreFrac;
					// The halo fades to zero before the sprite's edge: at the cap
					// exp(-4) alone left it above the discard there, which cut the
					// brightest halos square.
					float light = exp(-8.0 * rc * rc) * vIntensity
						+ vHalo * exp(-4.0 * r * r) * smoothstep(1.0, 0.8, r);
					if (light <= 0.004) discard;
					// Alpha 1 under the material's additive blending: the light is
					// added to what is behind it and never covers it.
					gl_FragColor = vec4(vColor * light, 1.0);
				}
			`,
			transparent: true,
			// Additive, so overlapping stars brighten rather than occlude, and the
			// bloom pass downstream has something to bloom.
			blending: THREE.AdditiveBlending,
			depthWrite: false,
			depthTest: false,
		});

		// One group, so the "the sphere follows the camera" write below is one
		// write for both layers.
		this.starGroup = new THREE.Group();
		this.systemStars = this.pointLayer(
			"stars-systems",
			systemField(this.world.galaxy, this.world.system.record),
		);
		// The invented layer gets no field: it is built once, handed to the group,
		// and never read again — which *is* the design, and a field named
		// `faintStars` that nothing reads invites a search for the reader that
		// does not exist. The derived layer keeps one, because
		// `rebuildDerivedSky` swaps its geometry through it.
		this.starGroup.add(
			this.pointLayer("stars-faint", faintField(this.world.seed)),
			this.systemStars,
		);
		this.backdropScene.add(this.starGroup);
	}

	/** Wrap one `StarField` in a `Points` on the shared sky material. */
	private pointLayer(name: string, field: StarField): THREE.Points {
		const points = new THREE.Points(
			this.starGeometry(field),
			this.starMaterial,
		);
		points.name = name;
		// Nothing else is in this scene and the sphere surrounds the camera, so
		// frustum culling has nothing to win and one bounding-sphere test to lose.
		points.frustumCulled = false;
		return points;
	}

	/**
	 * Redraw the sky's derived layer for the system the player is now standing
	 * in. Called from `rebuildSystem`, which a jump runs (#187).
	 *
	 * Why it is worth rebuilding 255 points on every arrival: this layer is its
	 * own buffer, so an arrival costs 255 vertices and not the 4,255 that one
	 * geometry holding both populations would re-upload to change 255 of them.
	 * What that costs is measured, and lives once: `docs/specs/galaxy-generation.md`
	 * §12, reprinted by `scripts/measure-sky-density.ts cost`. Neither `backdrop.ts`
	 * nor `systemField` carries a number — both point there — so this points there
	 * too rather than at a docstring that hands the reader on.
	 */
	private rebuildDerivedSky() {
		const field = systemField(this.world.galaxy, this.world.system.record);
		const geometry = this.systemStars.geometry;
		this.systemStars.geometry = this.starGeometry(field);
		// **After** the swap, not before: disposing the geometry still attached
		// to the points would free what the frame in flight is drawing with.
		geometry.dispose();
	}

	/** The attribute buffers for one `StarField`.
	 *
	 *  Custom attribute names rather than `color`/`size`: a `ShaderMaterial`
	 *  declares its own attributes, and borrowing the names the built-in
	 *  materials use invites a collision with the chunks Three injects when a
	 *  define like USE_COLOR is set. */
	private starGeometry(field: StarField): THREE.BufferGeometry {
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute(
			"position",
			new THREE.BufferAttribute(field.positions, 3),
		);
		geometry.setAttribute("aColor", new THREE.BufferAttribute(field.colors, 3));
		geometry.setAttribute("aSize", new THREE.BufferAttribute(field.sizes, 1));
		return geometry;
	}

	/** What every body's visual is built with. One spelling, because
	 *  `redrawBodyAs` builds them too, and a third option added to one call site
	 *  and not the other is a body drawn under a different star than its
	 *  neighbours. */
	private bodyVisualOptions() {
		return {
			sunColor: this.world.system.contents.star.color,
			starTint: this.world.system.contents.star.color,
		};
	}

	private buildBodies() {
		// One unit sphere, shared by every body, sized per body with `mesh.scale`.
		//
		// Not a memory saving — it is what makes the handoff a scale assignment
		// rather than a geometry rebuild. Baking the radius into the geometry means
		// a body crossing `HANDOFF_KM` has to be re-tessellated at the new scale
		// mid-flight, which allocates on the frame the player is most likely to be
		// looking at the thing.
		//
		// From `planet-surface.ts`, which owns both tiers, because a surface drawn
		// at fewer segments than the atmosphere shell around it is a polygon
		// inside a smooth shell — one invariant rather than two settings. Bodies
		// start far and `setLayer` swaps the tier on the handoff it already
		// re-parents them with.
		const unitSphere = surfaceSphere("far");
		for (const body of this.world.system.bodies) {
			// A station is the one body that is not a sphere: #13 §7's three
			// silhouettes, built in kilometres. Everything else — star, planet,
			// moon — shares the unit sphere above.
			// The placed-body → station join lives in sim, like the pose: the two
			// representations disagreeing is a generator fault, not a rendering
			// question, and `stationOf` throws where `colorFor` already does.
			const station =
				body.kind === "station"
					? stationOf(this.world.system, body.id)
					: undefined;

			let mesh: THREE.Object3D;
			if (station) {
				// One core radius across, like the unit sphere — so the scaling rule
				// below is the same for every body regardless of kind.
				// `body.color` is `STATION_COLORS[station.type]` — §7's secondary
				// cue, which the mesh paints its hull with.
				// **The station's own berth draw**, not the default: the drawn bay
				// and the sim's catalogue have to agree about which side an
				// outpost's seeded berth is on, and a mesh built at seed 0 while
				// `interiorOfStation` reads `station.berthSeed` puts the ship on a
				// berth with no pad under it. **And its own form** (node #717): the // glossary-ignore: pad
				// system picked it from the role's pool, and the sim's proxy reads the
				// same field, so what is drawn is what is solid.
				const built = buildStationMesh(station, body.color);
				mesh = built.root;
				// **E10's other half.** `station-mesh.ts` built the shields as
				// geometry and supplied no pixels, because that module is
				// headless-tested with no `document` reference in it. The renderer
				// is where a canvas is allowed to exist, so the name is drawn here
				// — once per station at build, not per frame: the name never
				// changes, and #109 makes it a fixed-slot seeded value that does
				// not move.
				paintNameplates(built, this.nameOfStation(body.id));
				// #201. After the nameplates, so the plates — `MeshBasicMaterial`,
				// a lit sign — are already in the subtree the rule refuses them
				// from rather than being added behind the walk's back.
				this.markedOcclusion.push([
					`station-${station.type}`,
					markOcclusion(built.root),
				]);
				this.stationVisuals.set(body.id, built);
				this.registerInteriorPresentation(body.id, built);
			} else if (body.appearance) {
				// #54's classes, drawn by the game rather than by the gallery.
				//
				// The class arrives on the body (`sim.ts`), computed from the
				// generator's own `aAu`, `isGasGiant` and star luminosity — so this
				// is a lookup, not a second derivation. `body.color` is no longer
				// what a planet is painted with; it stays because the scanner and
				// the target markers read it, and a symbol that changed colour with
				// the terminator would be unreadable.
				const visual = buildBodyVisual(
					body.appearance,
					unitSphere,
					this.bodyVisualOptions(),
				);
				this.bodyVisuals.set(body.id, visual);
				mesh = visual.group;
			} else {
				// A body the contents does not classify. `appearanceOf` throws
				// rather than returning `undefined` for anything but a station, and
				// a station took the branch above — so this is unreachable today and
				// is a visible grey rather than a crash if that ever stops being
				// true.
				mesh = new THREE.Mesh(
					unitSphere,
					new THREE.MeshStandardMaterial({
						color: body.color,
						roughness: 0.9,
						metalness: 0.0,
					}),
				);
			}
			mesh.name = body.id;
			this.meshes.set(body.id, mesh);
			// Everything starts far. The arrival point is 1 AU from the star and a
			// real crossing from every station, so this is the truth on frame one
			// rather than a default — and `render` corrects it before the first draw
			// in any case.
			this.setLayer(body, "far");
		}

		this.starBody = this.world.system.bodies.find((b) => b.kind === "star");
		// The warm-up is **not** called here, and that is deliberate: this runs
		// before the composer exists, and a program compiled with no render
		// target bound is keyed to the default framebuffer's colour space rather
		// than the composer target's (sage, PR #254). The constructor and the
		// jump path both call it once the composer is up.
	}

	/**
	 * Compile all three of #207's relief programs for every class in this
	 * system, at system build, so a band change in flight never hitches.
	 *
	 * A path is a `#define`, so each band is a different program and the first
	 * frame that selects one pays its compile. That frame is the one a body
	 * crosses a threshold on, which is a frame the player is looking at the
	 * body — the worst possible place to spend a compile.
	 *
	 * **`renderer.compile` on the live scenes, not on a hidden mesh.** The node
	 * suggested a hidden one, and an earlier version of this comment rejected
	 * that by claiming three skips invisible objects — which is false, and sage
	 * caught it (PR #254). `WebGLRenderer.compile` uses `traverseVisible` only to
	 * gather lights; materials are initialised through a plain `scene.traverse`,
	 * so a hidden mesh would have compiled perfectly well.
	 *
	 * The real reason is smaller and holds: the bodies are already here, already
	 * carry the right class, and are the exact materials the frame loop will
	 * switch. A hidden stand-in is a second thing to build, keep in step with
	 * the class roster, and dispose — for a warm-up that costs the same either
	 * way.
	 *
	 * Every body is put back on the path it had, which on a fresh system is
	 * four-tap for all of them; `render` selects the real band on the first
	 * frame. The cost is three compiles per *class* rather than per body,
	 * because `cachedFragment` keys on class and path and three's own program
	 * cache keys on the source string.
	 */
	/**
	 * Draw at most `BAKE_FACES_PER_FRAME` cube faces, oldest bake first.
	 *
	 * The queue is drained rather than scanned: an entry whose body is gone, or
	 * whose bake has finished or been replaced, reports nothing left to draw and
	 * is dropped without spending any of the budget. So a stale entry costs one
	 * map lookup on the frame it surfaces, and the budget is only ever spent on
	 * a face that actually lands.
	 */
	/**
	 * Start a bake for one body and put it on the schedule.
	 *
	 * **One entry point, because the two halves are one act.** `startBake` on the
	 * handle allocates the cubes and the material; the queue is what draws into
	 * them. A caller that did the first without the second gets a bake that never
	 * fills — and it fails *quietly*, because the body keeps drawing from the
	 * cube it already had. That is exactly how two of `probe-planet-surfaces.mjs`'s
	 * own checks came to compare a cube against itself and report determinism.
	 *
	 * Public because the probe drives it: proving a bake is deterministic means
	 * baking a second time on demand, which nothing in the game asks for.
	 */
	rebake(id: string, facePx: number) {
		const visual = this.bodyVisuals.get(id);
		if (!visual?.canBake()) return;
		visual.startBake(facePx);
		this.bakeFacePx.set(id, facePx);
		this.bakeQueue.push(id);
	}

	private stepBakes() {
		let budget = BAKE_FACES_PER_FRAME;
		while (budget > 0 && this.bakeQueue.length > 0) {
			const id = this.bakeQueue[0];
			const visual = id === undefined ? undefined : this.bodyVisuals.get(id);
			if (!visual?.stepBake(this.renderer)) {
				this.bakeQueue.shift();
				continue;
			}
			budget--;
		}
	}

	private prewarmReliefPrograms() {
		// **Bound to the composer's target, because the colour space is in the
		// program's cache key** (sage, PR #254). `getProgramCacheKeyParameters`
		// pushes `outputColorSpace`, and `getParameters` derives it as the
		// renderer's own when no target is bound and `LinearSRGBColorSpace` when
		// one is. Every planet is drawn by a `RenderPass` into the composer's
		// target, so a warm-up with nothing bound compiles a variant the game
		// never uses and leaves the real one to compile on the first crossing —
		// a warm-up that is *entirely* wasted, with a green build behind it.
		const wasTarget = this.renderer.getRenderTarget();
		this.renderer.setRenderTarget(this.composer.renderTarget1);
		// The roster from the module that owns it. A second exhaustive list here
		// is how the instrument's copy went stale for a commit (sage, PR #254).
		// **The bake off for the relief walk** (#208). `applyReliefBand` swaps the
		// *procedural* material's program, and a body already drawn from a cube
		// would have the walk change a shader nothing is rendering — so `compile`
		// would not see the variant and the warm-up would silently do nothing for
		// that body. Nothing is baked this early on the boot path; it is the jump
		// path, where the previous system's bodies were, that this is for.
		this.setBakeAllowed(false);
		const paths = RELIEF_PATHS;
		const surfaceScenes = [
			[this.farScene, this.farCamera],
			[this.approachScene, this.approachCamera],
			[this.nearScene, this.nearCamera],
		] as const;
		const before = new Map<string, ReliefPath>();
		const surfaces = [...this.bodyVisuals.values()].map(
			(visual) => visual.surfaceMesh,
		);
		for (const [id, visual] of this.bodyVisuals)
			before.set(id, visual.reliefPath());
		for (const path of paths) {
			// `applyReliefBand`, not `setReliefPath`: the warm-up is the frame
			// loop's own work brought forward, and pinning every body during it
			// would switch #207's selector off for the whole session.
			for (const visual of this.bodyVisuals.values())
				if (reliefPathsFor(visual.surfaceClass()).includes(path))
					visual.applyReliefBand(path);
			for (const [scene, camera] of surfaceScenes)
				this.renderer.compile(scene, camera);
			this.planetHalfRes.prewarmSurfaces(
				this.renderer,
				this.approachCamera,
				surfaces,
			);
			const detailRestores = [...this.bodyVisuals.values()]
				.map((visual) => visual.prewarmFootprint())
				.filter((undo) => undo !== null);
			if (detailRestores.length) {
				for (const [scene, camera] of surfaceScenes)
					this.renderer.compile(scene, camera);
				this.planetHalfRes.prewarmSurfaces(
					this.renderer,
					this.approachCamera,
					surfaces,
				);
				for (const undo of detailRestores) undo();
			}
		}
		for (const [id, visual] of this.bodyVisuals) {
			const was = before.get(id);
			if (was) visual.applyReliefBand(was);
		}
		/**
		 * The world currently in view need not contain every planet class. A jump
		 * can make the next system's class appear on its first frame, though, so
		 * compile the selected #224 variant for the complete policy here rather
		 * than making that first class transition pay the shader-link hitch.
		 *
		 * One existing non-star visual stands in for the complete policy. The
		 * source is keyed by class and relief path, while its uniforms are not;
		 * a hidden duplicate would add another geometry and operational condition to keep in
		 * step solely to compile the same programs.
		 */
		const policyVisual = [...this.bodyVisuals.values()].find(
			(visual) => visual.surface !== "star",
		);
		if (policyVisual) {
			const wasClass = policyVisual.surfaceClass();
			const wasPath = policyVisual.reliefPath();
			for (const [surface, path] of Object.entries(PLANET_RELIEF_PATHS)) {
				policyVisual.setSurfaceClass(surface as SurfaceClass);
				policyVisual.applyReliefBand(path);
				for (const [scene, camera] of [
					[this.farScene, this.farCamera],
					[this.approachScene, this.approachCamera],
					[this.nearScene, this.nearCamera],
				] as const)
					this.renderer.compile(scene, camera);
				const undoDetail = policyVisual.prewarmFootprint();
				if (undoDetail) {
					for (const [scene, camera] of surfaceScenes)
						this.renderer.compile(scene, camera);
					this.planetHalfRes.prewarmSurfaces(
						this.renderer,
						this.approachCamera,
						surfaces,
					);
					undoDetail();
				}
			}
			policyVisual.setSurfaceClass(wasClass);
			policyVisual.applyReliefBand(wasPath);
		}
		/**
		 * And the baked programs (#208), which the loop above cannot reach.
		 *
		 * `applySurfaceBand("baked")` refuses while the cube is incomplete, and at
		 * this point in the boot every cube is — the bake has not had a frame yet.
		 * That refusal is right for drawing and wrong here, so `prewarmBaked`
		 * attaches the material past it and hands back the undo. Compiling against
		 * an unfilled cube is safe: `compile` does not draw.
		 *
		 * One compile per class, like the loop above, because the source string is
		 * what three's program cache keys on.
		 */
		this.setBakeAllowed(true);
		// The **bake** programs, which nothing above reaches: they draw a quad
		// into a cube target and are not in any of the three scenes. Left to the
		// first `stepBakes` they would compile on the frame after a jump, which
		// is the frame the node says must not stall.
		for (const visual of this.bodyVisuals.values())
			visual.prewarmBake(this.renderer);
		const restores: (() => void)[] = [];
		for (const visual of this.bodyVisuals.values()) {
			const undo = visual.prewarmBaked();
			if (undo) restores.push(undo);
		}
		if (restores.length > 0) {
			for (const [scene, camera] of surfaceScenes)
				this.renderer.compile(scene, camera);
			this.planetHalfRes.prewarmSurfaces(
				this.renderer,
				this.approachCamera,
				surfaces,
			);
			for (const undo of restores) undo();
		}
		this.planetHalfRes.prewarmComposite(
			this.renderer,
			this.approachCamera,
			this.composer.renderTarget1,
		);
		this.renderer.setRenderTarget(wasTarget);
	}

	/**
	 * The rig that lights whatever `buildBodies` drew — **once per `Game`, and
	 * not once per system** (#187).
	 *
	 * Split out of `buildBodies` because a jump calls that a second time and
	 * this must not run again: `layerLights` is a `push`, and the suns and
	 * hemispheres are `scene.add`ed, so a second pass would double every light
	 * in every layer and the symptom would be a system that is simply twice as
	 * bright as the one before it. Nothing here is per-system — a directional
	 * light has no position, only a direction, and the direction is aimed at
	 * the star every frame — which is exactly why the split is safe.
	 *
	 * The one part that *is* per-system is the baked environment, whose tint
	 * comes from the star's own colour; `buildEnvironment` is called again on a
	 * jump and disposes what it replaces.
	 *
	 * The `layerLights` docstring said "built once by `buildLights`" while the
	 * loop lived in `buildBodies`. The method exists now.
	 */
	private buildLights() {
		// One light per layer, both standing in for the same star. A single light
		// cannot serve two scenes at two scales — a `PointLight` at the far
		// layer's star position is 1,500 units away there and 1.5·10⁸ km away
		// here, and its falloff would be wrong in whichever scene it was not
		// authored for. Directional light sidesteps that: it has no position, only
		// a direction, and the direction is the same in both.
		// **And the cabin's scene, which is lit as it was in the near layer
		// (#651).** It left that layer so the bay could not stand inside it, not
		// so it could be lit differently: the same sun, hemisphere and fill, and
		// below, the same environment.
		for (const scene of [
			this.farScene,
			this.approachScene,
			this.nearScene,
			this.cabinScene,
		]) {
			// The cabin keeps the same rig with one exception it earned: see
			// `CABIN_HEMISPHERE_GAIN`.
			const cabinScene = scene === this.cabinScene;
			const sun = new THREE.DirectionalLight(
				LIGHT_RIG.sun.color,
				LIGHT_RIG.sun.intensity,
			);
			sun.name = "sun";
			scene.add(sun);
			// A little ambient, so an unlit hull is dark rather than black. Space has
			// no ambient light; a screen with no detail in the shadows has no
			// information in it either.
			//
			// A hemisphere rather than the flat `AmbientLight` this was (#99): a
			// flat lift has no gradient, and a flat-lit object has no edges. Its
			// axis is aimed at the star each frame rather than at world up, because
			// "up" means nothing out here — what the eye reads is a star side that
			// is lifted and a far side that is not.
			const hemi = new THREE.HemisphereLight(
				LIGHT_RIG.hemisphere.sky,
				LIGHT_RIG.hemisphere.ground,
				hemisphereIntensityFor(cabinScene, this.settings.value.quality),
			);
			hemi.name = "hemisphere";
			scene.add(hemi);
			// Held rather than found again each frame. The names stay for a probe
			// to address them by, but the render loop indexes this instead: a
			// `getObjectByName` walks every descendant, and the near scene holds
			// every drawn body.
			this.layerLights.push({ scene, sun, hemisphere: hemi });
		}
		// The image-based term, baked once from the star's own colour. This is the
		// change that makes `metalness` mean anything: before it, every metal
		// surface was subtracting diffuse and adding nothing back, and the trade
		// station rendered as flat grey facets. `light-rig.ts` has the figures.
		//
		// One texture across all three layers, for the same reason one direction
		// serves all three suns: an environment has no position, only directions.
		this.buildEnvironment();

		// A camera-side fill, near layer only — and it is a fix rather than a
		// flourish. Measured on the first render: with the star behind the ship,
		// the hull took no light at all and rendered as a black cutout that could
		// be identified only by the stars it occluded. Ambient alone did not save
		// it, because ambient is flat and a flat-lit cube has no edges.
		//
		// Off-axis rather than straight down the barrel: a light exactly at the
		// camera flattens everything it touches, which is the other way to make a
		// cube unreadable. Far-layer bodies deliberately do not get one — a planet
		// lit from the viewer's shoulder would lose its terminator, and the
		// crescent is the whole reason it reads as a sphere.
		const fill = new THREE.DirectionalLight(
			LIGHT_RIG.fill.color,
			LIGHT_RIG.fill.intensity,
		);
		fill.name = "fill";
		this.nearScene.add(fill);
		// The cabin had this fill while it was in the near layer, and keeps it.
		const cabinFill = fill.clone();
		this.cabinScene.add(cabinFill);
		this.fills = [fill, cabinFill];
		// Allocate the fixed flood pool before the first frame. Installing a
		// bay must not change numPointLights and recompile the whole near scene.
		for (let i = 0; i < 4; i++) {
			const copy = new THREE.PointLight(0xffffff, 0);
			copy.name = `interior-flood-pool:${i}`;
			this.nearScene.add(copy);
			this.interiorFloodPool.push(copy);
			this.mirrorIntoCabin(copy);
		}

		// **#201: one shadow-casting light in the game, and it is the near
		// layer's sun.** The far and approach suns are left alone — a planet
		// three astronomical units away has nothing in front of it to receive,
		// and its own surface shader never samples a shadow map in any case
		// (`planet-surface.ts` is a `ShaderMaterial`; the environment does not
		// reach it either, for the same reason).
		//
		// The cockpit's two point lights are left alone too, and that is a
		// decision rather than an omission: a point light's shadow is six
		// renders of the scene into a cube, per light, per frame. The sun is the
		// direction the cabin was missing.
		const nearSun = this.layerLights.find(
			(rig) => rig.scene === this.nearScene,
		);
		// **#651: the cabin's own sun casts in cockpit view, and only there.**
		// In cockpit view the fitted subject was already the cabin alone
		// (`fitShadowCamera`), so the shadow a player saw was the cabin's on
		// itself — and the cabin is in its own scene now, where the near sun's
		// map cannot reach. One sun casts per frame, so the map count a frame
		// renders is unchanged; `shadowSun` names whichever it is.
		const cabinSun = this.layerLights.find(
			(rig) => rig.scene === this.cabinScene,
		);
		if (cabinSun) {
			this.cabinShadowSun = cabinSun.sun;
			this.armShadowSun(cabinSun.sun, this.cabinShadowTarget, this.cabinScene);
		}
		if (nearSun) {
			this.nearShadowSun = nearSun.sun;
			// **A target of its own, in the scene.** Every other light here aims
			// by `position` alone against the default target at the origin, which
			// works because a directional light's *direction* is all three layers
			// read. A shadow camera reads the position as well: it stands at the
			// light and looks at the target, so a subject that is not at the
			// origin — a station four kilometres away — needs the pair moved
			// together. `render` sets both, and the direction between them stays
			// exactly `STAR_DIR`, so nothing about the lighting changes.
			this.armShadowSun(nearSun.sun, this.nearShadowTarget, this.nearScene);
			// `up` is set per frame in `fitShadowCamera`, not here: three's
			// shadow camera is aimed with `lookAt`, which is degenerate when the
			// view direction is parallel to `up` — and the view direction here is
			// the star's, which sweeps the whole sphere as the ship crosses a
			// system.
			//
			// **The stored choice is applied where the composer is built, not
			// here**, and the difference took a red build to establish. Both
			// passes were on at boot whatever the player had saved — the shadow
			// because `buildEnvironment` ends with `applyQuality` before this
			// block assigns `shadowSun`, the ambient occlusion because the
			// composer does not exist yet either — and the obvious repair was a
			// `setOcclusion()` at each of the two sites. It is one call, at the
			// later of them: by the time the composer has its pass this field is
			// long since set, so a call here is inert. Deleting it leaves
			// `probe-occlusion.mjs`'s cold-boot row green, which is how that was
			// found and why it is not here.
		}
	}

	/** The near layer's sun, once `buildLights` has given it a shadow camera
	 *  (#201). It casts in chase view. */
	private nearShadowSun: THREE.DirectionalLight | null = null;
	/** What that sun looks at. Moved to the fitted subject's centre each frame;
	 *  `buildLights` says why a target object is needed at all. */
	private readonly nearShadowTarget = new THREE.Object3D();
	/** The cabin scene's sun and its target: the caster in cockpit view (#651). */
	private cabinShadowSun: THREE.DirectionalLight | null = null;
	private readonly cabinShadowTarget = new THREE.Object3D();
	/** Whether this frame draws the cabin: the one rule the cabin pass, its
	 *  shadow caster and the AO target all read (#651). */
	private get drawsCabin() {
		const visible = this.view === "cockpit" && !this.cabinHidden;
		return visible && this.deathSequence?.beat !== "dark";
	}
	/** The one sun that may cast this frame (#201, #651). */
	private get shadowSun(): THREE.DirectionalLight | null {
		return this.drawsCabin ? this.cabinShadowSun : this.nearShadowSun;
	}
	/** The target of `shadowSun`. */
	private get shadowTarget(): THREE.Object3D {
		return this.drawsCabin ? this.cabinShadowTarget : this.nearShadowTarget;
	}
	/** The camera-side fill, near layer and cabin, aimed together each frame. */
	private fills: THREE.DirectionalLight[] = [];
	/** Scratch for the frame's subject list, so a render allocates no array. */
	private readonly shadowCandidates: ShadowSubject[] = [];

	/** The two star-aimed lights of each layer, with the scene they belong to.
	 *  Built once by `buildLights` — once per `Game` and not per system, which
	 *  is what that method's docstring is about — and read every frame. */
	private readonly layerLights: {
		scene: THREE.Scene;
		sun: THREE.DirectionalLight;
		hemisphere: THREE.HemisphereLight;
	}[] = [];

	/** What `shadowMap.autoUpdate` was before the ambient-occlusion pass pinned
	 *  it, so the pass restores the renderer's setting rather than assuming it
	 *  was on (#201). */
	private shadowAutoUpdate = true;

	/** #201's ambient-occlusion pass, kept as a field for the reason `bloomPass`
	 *  is: the quality gate enables and disables it per frame, and
	 *  `measure-occlusion-cost.mjs` needs the same switch without going through
	 *  the settings store. Built with the composer. */
	private gtaoPass!: GTAOPass;

	/** The baked lighting environment, kept so the quality setting can put it
	 *  back after dropping it — `scene.environment = null` is how low drops it,
	 *  and the texture has to survive that to be reassigned.
	 *
	 *  **Baked per system, from that system's own star.** It was baked once per
	 *  `Game` while there was no path that changed the system a game is in;
	 *  `rebuildSystem` calls `buildEnvironment` again on every jump (#187),
	 *  which is why that method disposes what it is replacing rather than
	 *  assuming it is the first call. */
	private environmentMap: THREE.Texture | null = null;
	private environmentTarget: THREE.WebGLRenderTarget | null = null;

	/** The pre-PMREM equirectangular source, kept so it can serve as both
	 *  `scene.environment` (convolved) and `backdropScene.background` (raw).
	 *  Disposed and rebuilt on every jump alongside `environmentMap`. */
	private environmentSource: THREE.Texture | null = null;
	private nebulaTarget: THREE.WebGLRenderTarget | null = null;
	/** Development comparison only; the shared galactic sky is on in production. */
	private readonly nebulaOptions = nebulaOptions(
		import.meta.env.DEV ? window.location.search : "",
	);
	coriolisPlanetshineGain = CORIOLIS_PLANETSHINE_GAIN;
	private nebulaJob: NebulaBakeJob | null = null;
	private nebulaFailed = false;
	private skyReady: Promise<void> = Promise.resolve();
	get nebulaPending() {
		return this.nebulaJob !== null;
	}
	async whenSkyReady() {
		let pending: Promise<void>;
		do {
			pending = this.skyReady;
			await pending;
		} while (pending !== this.skyReady);
	}
	nebulaBakeStats: {
		width: number;
		height: number;
		submitMs: number;
		strips: number;
		elapsedMs: number;
	} | null = null;

	/** What the sky on screen was baked from. Public for `probe-light-rig.mjs`,
	 *  which reads it to put the system's own sky back after baking its own. */
	skyBake: (SkyBakeParams & { nebula?: boolean }) | null = null;

	/**
	 * Bake the sky once per system in the world frame (node #433, closing #100).
	 *
	 * The same equirectangular image serves as both the drawn backdrop
	 * (`backdropScene.background`) and the reflection environment
	 * (`scene.environment` via PMREM), with no per-frame
	 * `Scene.environmentRotation`. It is haze, gas and the floor, and **no star**
	 * (the principal's decision of 2026-10-04): a lobe baked toward the star from
	 * wherever the ship stood at bake time sat up to 65.7° off the true star at
	 * the station. The star's light is the direct sun's, aimed every frame by
	 * `aimLayerLights`.
	 *
	 * `PMREMGenerator` convolves the equirectangular image into the roughness
	 * chain every `MeshStandardMaterial` samples. It is a handful of small
	 * render passes at load and nothing per frame — which is what makes this
	 * affordable at all, and why the quality gate is about the per-fragment
	 * sample rather than about this call.
	 *
	 * The source is `light-rig.ts`, which knows nothing about Three.js, so the
	 * model is testable; this derives the system's parameters and `bakeSky`
	 * turns them into textures.
	 */
	private buildEnvironment() {
		// Haze: direction toward the galactic core, in world frame.
		const record = this.world.system.record;
		// Read once per system and kept: the Core mark on the glass draws from
		// this same value (node #478), so the glow and the mark cannot disagree.
		const core = systemCoreBearing(record);
		this.coreDir = core;
		// Strength: how far from the cluster centre this system is. Systems near
		// the centre see an almost uniform sky; rim systems see a bright core
		// direction. Normalised by the galaxy radius so it ranges ~0..1.
		const rLy = Math.hypot(record.pos.x, record.pos.y, record.pos.z);
		const hazeStrength = Math.min(1, rLy / GALAXY_RADIUS_LY);

		// Gas: per-system nebula colour and density, from DOMAIN.GAS.
		const starColor = this.world.system.contents.star.color;
		const gasRand = stream(record.seed, DOMAIN.GAS);
		const gas = gasParamsFrom(starColor, gasRand);

		const bakeParams: SkyBakeParams = {
			haze: core
				? { coreBearing: [core.x, core.y, core.z], strength: hazeStrength }
				: null,
			gas: this.nebulaOptions.enabled ? null : gas,
		};
		this.bakeSky({ ...bakeParams, nebula: this.nebulaOptions.enabled });
	}

	/**
	 * Bake `sky` and hand it to the backdrop and all three layers.
	 *
	 * Public for `probe-light-rig.mjs`, and nothing in the game calls it but
	 * `buildEnvironment`. The probe's question is whether the bake reaches a
	 * hull *pointing the right way* in the world frame, and a system's own sky
	 * may be too even to answer it — seed 47's lights the two faces it compares
	 * within 4% of each other. So the probe bakes a haze it chose, through this
	 * same path, and reads which face it lit; the system's `skyBake` goes back
	 * through here afterwards.
	 */
	bakeSky(sky: SkyBakeParams & { nebula?: boolean }) {
		this.nebulaJob?.cancel();
		this.nebulaJob = null;
		this.nebulaFailed = false;
		// Idempotent by disposal rather than by assuming a single call: a PMREM
		// cube is a GPU texture, and a second bake that dropped the first would
		// leak it silently.
		this.environmentTarget?.dispose();
		this.environmentTarget = null;
		// A render target owns its texture; dispose that owner exactly once.
		if (!this.nebulaTarget) this.environmentSource?.dispose();
		this.nebulaTarget?.dispose();
		this.nebulaTarget = null;
		this.nebulaBakeStats = null;
		this.skyBake = sky;
		const { data, width, height } = equirectEnvironment(sky);

		const source = new THREE.DataTexture(
			data,
			width,
			height,
			THREE.RGBAFormat,
			THREE.FloatType,
		);
		source.mapping = THREE.EquirectangularReflectionMapping;
		source.colorSpace = THREE.LinearSRGBColorSpace;
		source.needsUpdate = true;
		this.environmentSource = source;
		const pmrem = new THREE.PMREMGenerator(this.renderer);
		this.environmentTarget = pmrem.fromEquirectangular(source);
		this.environmentMap = this.environmentTarget.texture;
		// The PMREM's own render targets are done; the source is kept for the
		// backdrop background and disposed on the next bake.
		pmrem.dispose();
		// Once, here: it is a constant, and `applyQuality` runs on every quality
		// change — writing it there dirtied every material's uniforms for a value
		// that cannot have changed.
		for (const { scene } of this.layerLights)
			scene.environmentIntensity = LIGHT_RIG.environmentIntensity;
		this.applyQuality();
	}

	/** Complete the arrival bake before installing its sky and reflections. */
	private beginNebulaSky() {
		if (
			!this.skyBake?.nebula ||
			!this.environmentSource ||
			this.nebulaTarget ||
			this.nebulaJob ||
			this.nebulaFailed
		)
			return;
		const base = this.environmentSource;
		const job = startNebulaBake(
			this.renderer,
			base,
			{
				worldSeed: this.world.seed,
				galaxy: this.world.galaxy.index,
				record: this.world.system.record,
			},
			this.nebulaOptions,
		);
		this.nebulaJob = job;
		this.skyReady = job.ready.then(async (target) => {
			// A jump or quality switch owns a newer job; never install stale gas.
			if (this.nebulaJob !== job) {
				target?.dispose();
				return;
			}
			if (!target) {
				this.nebulaJob = null;
				this.nebulaFailed = true;
				return;
			}
			this.nebulaTarget = target;
			this.environmentSource = target.texture;
			base.dispose();
			this.environmentTarget?.dispose();
			const pmrem = new THREE.PMREMGenerator(this.renderer);
			this.environmentTarget = pmrem.fromEquirectangular(target.texture);
			this.environmentMap = this.environmentTarget.texture;
			pmrem.dispose();
			this.nebulaBakeStats = {
				width: target.width,
				height: target.height,
				...job.stats,
			};
			this.applyQuality();
			// PMREM dimensions enter standard-material program keys. Warm the
			// authored stations again before a later layer crossing needs them.
			try {
				await this.prewarmShipyardPrograms();
			} catch (error) {
				// The sky is complete; a failed optimization must not block cards.
				console.warn("nebula station warm-up unavailable", error);
			} finally {
				if (this.nebulaJob === job) this.nebulaJob = null;
			}
		});
	}

	/**
	 * Apply the lighting row, including bloom — #98's quality gate.
	 *
	 * Assignment rather than a rebuild, so the setting is live: the player sees
	 * the same frame with and without the term, which is the only way to judge
	 * what it is worth. Rebaking on every change would also make the setting
	 * cost more than the thing it gates.
	 */
	private applyQuality() {
		const mode = LIGHT_RIG.quality[this.settings.value.quality];
		if (!mode.environment) {
			this.nebulaJob?.cancel();
			this.nebulaJob = null;
		} else this.beginNebulaSky();
		this.bloomPass.enabled = this.bloomDefault;
		// The cabin's hemisphere follows the setting (#912): low has no perimeter
		// lamps, so it takes `CABIN_LOW_QUALITY_HEMISPHERE_GAIN` instead of the cut
		// tuned against them. Every layer is assigned so the function stays the one
		// place that says which layer moves.
		for (const rig of this.layerLights)
			rig.hemisphere.intensity = hemisphereIntensityFor(
				rig.scene === this.cabinScene,
				this.settings.value.quality,
			);
		for (const { scene } of this.layerLights)
			scene.environment = mode.environment ? this.environmentMap : null;
		this.renderer.toneMappingExposure = mode.exposure;
		// Node #433: the baked equirectangular is the backdrop when the haze fill
		// is on. `low` drops it so only the star points remain. Three.js draws
		// `scene.background` with equirectangular mapping before anything else.
		this.backdropScene.background = mode.environment
			? this.environmentSource
			: null;
		// The hull half of the same gate (#101): low drops the seam normal map.
		// It is a separate call rather than a second field on `LIGHT_RIG`,
		// because that record is the lighting model and a texture on a material
		// is not part of it — `ship-surface.ts` owns what a hull surface costs.
		applyHullQuality(this.settings.value.quality);
		// The cabin half (#105), and the same rule for the same reason: one
		// answer for every plated surface in the game rather than one per
		// surface. `cockpit-surface.ts` owns what a cabin surface costs.
		applyCockpitQuality(this.settings.value.quality);
		// #532's pass draws on both sides; `low` takes fewer streak samples.
		// Optional because this runs from `buildEnvironment`, before the
		// composer exists; the constructor reads the setting itself.
		this.witchspacePass?.setQuality(this.settings.value.quality);
		// #201's two passes. A call rather than two lines here for
		// `setComposerSamples`'s reason: an instrument that priced them by moving
		// the player's setting would write `localStorage` and notify every other
		// listener, and each term has to be movable on its own to be priced apart
		// from the other.
		this.setOcclusion();
	}

	/**
	 * Turn #201's shadow map and ambient occlusion on or off — **one row each**
	 * by default, an explicit pair for an instrument. The shadow reads the
	 * lighting row through `LIGHT_RIG.quality`; the occlusion reads its own `ao`
	 * row, which is the whole of what the principal's ruling changed.
	 *
	 * The shadow gate is `castShadow` on the one light rather than
	 * `renderer.shadowMap.enabled`. **Both are program keys and the difference
	 * is not that one is free** — that is what an earlier version of this
	 * paragraph claimed, and it is wrong: `WebGLLights` counts shadow-casting
	 * directional lights, `WebGLPrograms` puts `numDirLightShadows` in the cache
	 * key, so flipping the light's flag also lands on a shader variant the
	 * context may not have built yet. What it buys is *which* variants: the two
	 * this setting moves between are the two the game already draws, so the pair
	 * is compiled once each and switching thereafter is a cache hit, while
	 * `shadowMap.enabled` is a renderer-wide flag whose effect on the frame was
	 * measured and is larger than the pass it gates —
	 * `probe-ship-visuals.mjs`'s seam row and `probe-navigation-console.mjs`'s
	 * frame count both moved when it alone was flipped.
	 */
	setOcclusion(shadows?: boolean, ao?: boolean) {
		this.occlusionWanted = {
			shadows:
				shadows ?? LIGHT_RIG.quality[this.settings.value.quality].shadows,
			// The player's own row since the principal's ruling on #235, not the
			// lighting key. `light-rig.ts` says why the two were separated, and
			// #241's gate sits in front of both of them either way: a row says
			// whether the player wants the term at all, the gate says whether
			// this frame is one where it shows anything.
			ao: ao ?? this.settings.value.ao === "on",
		};
		// **An explicit argument pins the pass past #241's gate, and a bare call
		// un-pins it.** `probe-occlusion.mjs` and
		// `scripts/measure-occlusion-cost.mjs` both name the arm they are
		// measuring, and a gate that overrode them would silently re-arm the
		// control: an instrument asking for "shadow on" in empty space would
		// measure the gate refusing, and report the pass as free. `undefined`
		// rather than `arguments.length` so a caller reading the signature can
		// see which half it is pinning.
		this.occlusionPinned = shadows !== undefined || ao !== undefined;
		this.applyOcclusion();
	}

	/**
	 * Pin every planet's surface program, or hand them back to the bands.
	 *
	 * **`"baked"` is a pinnable path** (#208), which is what lets an instrument
	 * take a reading inside a band the selector would refuse — the `planet-fill`
	 * capture the resolution finding owes, and the 2 radii and 1.02 radii cells
	 * of the ablation ladder. It is still refused where there is no complete
	 * cube, so an instrument settles the bake queue first and reads the path
	 * back.
	 *
	 * **The same shape as `setOcclusion`, and for the same reason**, which the
	 * comment above states in full: an instrument that names an arm must not
	 * have the frame loop overwrite it. Here the failure would be quieter than
	 * the occlusion one. `measure-planet-cost.mjs` sets a path through
	 * `setSurfaceAndRelief` and then reads the `?fps` line; with a per-frame
	 * selector running, the very next frame would put the path back and the
	 * table would print the *selector's* choice under the arm's label, in every
	 * cell, with nothing red anywhere. That is the trap this file already
	 * records for the vignette, where a probe measured its own assignment being
	 * overwritten.
	 *
	 * `null` un-pins. A pinned path is written once, here, rather than every
	 * frame: the recompile is the expensive part and a pin does not change.
	 */
	setSurfacePin(path: SurfacePath | null) {
		if (path === null) {
			for (const visual of this.bodyVisuals.values()) visual.unpinSurface();
			return;
		}
		for (const visual of this.bodyVisuals.values()) visual.setSurfacePath(path);
	}

	/**
	 * Take the baked program off the menu for every body, or put it back (#208).
	 *
	 * **Not a pin**, which is the whole reason it is a second entry point beside
	 * `setReliefPin`. `baked: off` is a control arm — it says "measure the same
	 * body with #207's bands still choosing" — and pinning would switch the
	 * selector off along with the thing being measured, which is the confound
	 * `measure-light-cost.mjs` records under a different name.
	 *
	 * A body already drawn from a cube reverts on the call rather than on the
	 * next band crossing, because an arm that landed several seconds later would
	 * be attributed to whatever the instrument did next.
	 */
	setBakeAllowed(allowed: boolean) {
		for (const visual of this.bodyVisuals.values())
			visual.setBakeAllowed(allowed);
	}

	/**
	 * Write the two flags from the player's row, the pin, and #241's gate.
	 *
	 * **Both guards are real and both have a call site that follows them.**
	 * `applyQuality` runs from `buildEnvironment`, which is inside `buildLights`
	 * — before the sun is wired and long before the composer exists — so on the
	 * boot path this runs twice against two null fields. Each field's own
	 * construction site calls `setOcclusion` again, which is what makes the
	 * player's saved setting arrive. Neither guard is a "harmless" skip:
	 * dropping either call site leaves that pass on at boot whatever was saved,
	 * and nothing in the frame says so.
	 *
	 * The gate is an `&&` rather than a third state: `quality: low` still turns
	 * both passes off outright, and the gate only ever declines work that
	 * `quality: high` would otherwise pay for nothing.
	 */
	private applyOcclusion() {
		const casting = this.shadowSun;
		for (const sun of [this.nearShadowSun, this.cabinShadowSun]) {
			if (!sun || sun === casting) continue;
			// **And its target home**, for `fitShadowCamera`'s reason: a sun's
			// direction is `position - target` and only the casting sun is
			// fitted, so a target left on the other view's subject would swing
			// this sun onto a new bearing for as long as the view lasts.
			sun.castShadow = false;
			sun.target.position.set(0, 0, 0);
		}
		const pinned = this.occlusionPinned;
		if (casting)
			casting.castShadow =
				this.occlusionWanted.shadows &&
				(pinned || this.occlusionGate.shadow.open);
		if (this.gtaoPass)
			this.gtaoPass.enabled =
				this.occlusionWanted.ao && (pinned || this.occlusionGate.ao.open);
		this.holdHullCasters(!pinned && rockShadowOnly(this.occlusionGate));
	}

	private heldHullCasters: THREE.Object3D[] | null = null;
	private holdHullCasters(hold: boolean) {
		if (hold && !this.heldHullCasters) {
			const casters: THREE.Object3D[] = [];
			this.shipMesh?.traverse((o) => {
				if (o.castShadow) casters.push(o);
			});
			for (const o of casters) o.castShadow = false;
			this.heldHullCasters = casters;
		} else if (!hold && this.heldHullCasters) {
			for (const o of this.heldHullCasters) o.castShadow = true;
			this.heldHullCasters = null;
		}
	}

	/**
	 * What the gate is doing, for a probe and for an instrument — #241.
	 *
	 * A read-only view rather than four public fields, and no permanent HUD
	 * element: the four numbers a check needs are the row's answer, whether an
	 * instrument has pinned it, whether the gate is open, and the enclosure the
	 * gate read. Without this, `probe-occlusion.mjs`'s cold-boot arms could only
	 * see the two flags — and with a gate in front of them, a saved `high` in
	 * open space produces the same two `false`s as a saved `low`, so the arm
	 * that caught #201's boot bug twice would stop being able to.
	 */
	get occlusionState() {
		return {
			wanted: this.occlusionWanted,
			pinned: this.occlusionPinned,
			open: this.occlusionGate.shadow.open,
			aoOpen: this.occlusionGate.ao.open,
			pending: this.occlusionGate.shadow.pending,
			enclosureRad: enclosureRad(this.stationSubjects),
		};
	}

	/** What the player's row and any instrument pin ask for, before #241's gate
	 *  is applied to it. */
	private occlusionWanted = { shadows: false, ao: false };
	/** Whether an instrument named both halves explicitly, which wins over the
	 *  gate for as long as it is held. */
	private occlusionPinned = false;
	/** #241's gate, advanced once per frame in `render`. */
	private occlusionGate: OcclusionGates = CLOSED_GATES;
	/** This frame's near-layer stations, as shadow subjects. Built once at the
	 *  top of the shadow work and read by both the gate and `fitShadowCamera`,
	 *  because `subjectOf` walks a mesh's world matrix and doing it twice a
	 *  frame for the same station buys nothing. */
	private readonly stationSubjects: ShadowSubject[] = [];

	/**
	 * The near-layer stations, as shadow subjects, into the scratch array.
	 *
	 * Neither the cabin nor the player hull is one, and that is #241's whole
	 * point rather than an omission: the cabin is visible in every cockpit frame,
	 * so a gate that counted it would never close; and #233 measures the
	 * exterior shadow on the hull alone as *absent* rather than small —
	 * `mean|d|` 0.0000 at 20, 12 and 8 radii on a threshold-free column.
	 */
	private buildStationSubjects() {
		const into = this.stationSubjects;
		into.length = 0;
		for (const [id, layer] of this.layers) {
			if (layer !== "near") continue;
			const mesh = this.stationVisuals.get(id)?.root;
			if (mesh) into.push(subjectOf(mesh));
		}
		return into;
	}

	/**
	 * Re-gate the composer's multisampling — #200.
	 *
	 * A method rather than a line in the settings subscription because
	 * `probe-output-stage.mjs` and `scripts/measure-light-cost.mjs` both need the
	 * *same* switch with a count they name: a claim about antialiasing measured
	 * by moving the player's setting would move it through the store, notify
	 * every other listener, and write it to `localStorage`. The default argument
	 * is the player's row; an explicit one is a control arm.
	 */
	setComposerSamples(samples: number = this.settings.value.antialias) {
		// Clamped to what *this* context will multisample a half-float target at,
		// which is not what `MAX_SAMPLES` answers for. `output-stage.ts` has the
		// argument; the short version is that a count this context cannot grant
		// leaves the framebuffer incomplete and the frame black.
		// Called before the composer exists on some paths — a `!` here would
		// throw on boot. Harmless rather than a hole: the composer is *built* at
		// the player's count a few lines after the lights, from the same field.
		if (!this.composer) return;
		// Both buffers, because `EffectComposer` swaps them: multisampling one
		// would antialias alternate passes and read as a flicker rather than as a
		// missing term.
		setComposerSamples(
			[this.composer.renderTarget1, this.composer.renderTarget2],
			grantedSamples(this.renderer, samples),
		);
	}

	/**
	 * Move a body into a layer and size it for that layer's scale.
	 *
	 * The two halves are one operation and must stay one: a mesh reparented
	 * without being rescaled is drawn 10⁵ times too large or too small, which for
	 * a planet at the near scale fills the screen with a flat colour that reads as
	 * a shader bug rather than as a misplaced sphere.
	 *
	 * `Object3D.add` removes the mesh from its previous parent, so there is no
	 * `remove` to forget.
	 */
	private setLayer(body: Body, layer: "near" | "approach" | "far") {
		const mesh = this.meshes.get(body.id);
		if (!mesh) return;
		mesh.scale.setScalar(body.radiusKm * scaleFor(layer));
		// Detail follows the layer, on the same rule and at the same moment as the
		// scale — an assignment between two shared geometries, never a rebuild, so
		// nothing allocates on the frame the player is most likely to be looking
		// at the body. Only the surface mesh: the shells are one geometry each and
		// a body in the far layer draws them at a few pixels either way.
		const visual = this.bodyVisuals.get(body.id);
		visual?.setLayer(layer);
		/**
		 * A body with no cube at all gets one started, at the smallest size (#208).
		 *
		 * **Not sized by the layer**, which is where the first version of this
		 * looked and was wrong in a way nothing rendered differently:
		 * `massiveLayerFor` admits a massive body to `approach` or `far` and never
		 * to `near`, so a per-layer table gave every planet in the game the small
		 * cube however close it got and the large rung was never allocated at all.
		 * The size follows apparent size and is chosen in `render`, where the
		 * apparent size is; this only has to make sure something exists to
		 * pre-warm and to draw from before the first frame runs.
		 */
		if (!this.bakeFacePx.has(body.id)) this.rebake(body.id, BAKE_FACE_SIZES[0]);
		const scene =
			layer === "near"
				? this.nearScene
				: layer === "approach"
					? this.approachScene
					: this.farScene;
		scene.add(mesh);
		this.layers.set(body.id, layer);
	}

	private fitShipExterior(root: THREE.Group) {
		fitExterior(
			root,
			this.flownHull,
			this.flownHull === this.commander.hull
				? this.commander.loadout
				: stockLoadout(this.flownHull),
		);
	}

	private buildShip() {
		// One hull, and it is the player's.
		//
		// Chase used to carry an interceptor and a freighter alongside, as a
		// relative-scale check while the archetypes were being designed. They
		// were children of this mesh, so they inherited the player's orientation
		// and turned with it exactly — glued to the hull rather than flying
		// beside it, which the chase orbit made impossible to miss. Their job
		// belongs to `?model-viewer=ship`, which frames each hull against its own
		// declared reach; real traffic needs simulation positions, and those are
		// #26's to give.
		this.shipMesh = buildShipMesh(
			this.flownHull,
			HULL_SPECS[this.flownHull].variant,
		).root;
		// The muzzles, measured off this mesh before it is placed: here, with
		// the hull's, rather than on the first chase shot (sage rounds 1, 2).
		measureMuzzles(
			this.flownHull,
			HULL_SPECS[this.flownHull].variant,
			this.shipMesh,
		);
		// Every role's station maps now, beside the hull's: built lazily they
		// land inside a jump's populate, 32-47 ms a role under `worn`.
		warmStationMaps();
		this.fitShipExterior(this.shipMesh);
		this.shipMesh.name = "ship";
		this.heldHullCasters = null;
		// #201. Once at build, not per frame: a hull's materials do not change
		// class after it is built, and the walk is a full traverse.
		this.markedOcclusion.push(["ship", markOcclusion(this.shipMesh)]);
		this.nearScene.add(this.shipMesh);
		this.mountVentPlumes(this.shipMesh, this.flownHull);
		if (this.fleetReview) {
			this.buildFleetReview();
			// **After the review's hulls exist, and it is not decoration.** An
			// unmarked mesh has `castShadow` false, and `hideNonOccluders` reads
			// exactly that flag — so a review hull would be hidden from the
			// ambient occlusion's own G-buffer as well as casting nothing, and
			// the mode that exists to compare hulls side by side would compare
			// them under a different renderer from the one the game ships.
			for (const parked of this.fleet)
				this.markedOcclusion.push([
					`fleet-${parked.mesh.name || "hull"}`,
					markOcclusion(parked.mesh),
				]);
		}
	}

	/**
	 * The plumes for a hull root `buildShipMesh` just returned, in place of
	 * any set already mounted (#621). Read off the root **before** anything
	 * places it: the throats are measured in the root's own frame.
	 */
	private mountVentPlumes(root: THREE.Group, hull: HullId) {
		const plumes = buildVentPlumes(root, hull);
		if (this.ventPlumes) {
			this.ventPlumes.object.removeFromParent();
			this.ventPlumes.object.geometry.dispose();
		}
		this.ventPlumes = plumes;
		this.nearScene.add(plumes.object);
	}

	/** Node #831: called after a background hull installs, including cached
	 *  Traffic outside the materialisation range. Roots retain their identity
	 *  so contacts, fleet slots and scene membership need no reassignment.
	 *  Every after-boot hull's stand-ins are rebuilt (node #814); a root whose
	 *  hull is not yet installed is left as it is. */
	private refreshAuthoredHulls(): void {
		if (rebuildAuthoredStandIn(this.shipMesh)) {
			this.fitShipExterior(this.shipMesh);
			this.mountVentPlumes(this.shipMesh, this.flownHull);
			const marked = this.markedOcclusion.findIndex(
				([name]) => name === "ship",
			);
			if (marked >= 0)
				this.markedOcclusion[marked] = ["ship", markOcclusion(this.shipMesh)];
		}
		rebuildAuthoredStandIn(this.tenderMesh);
		// A rebuilt hull's throats are measured again on its next firing frame.
		for (const root of this.trafficMeshes.values())
			if (rebuildAuthoredStandIn(root)) this.npcPlumes.forget(root);
		for (const parked of this.fleet) {
			if (!rebuildAuthoredStandIn(parked.mesh)) continue;
			const name = `fleet-${parked.mesh.name || "hull"}`;
			const marked = this.markedOcclusion.findIndex(([key]) => key === name);
			if (marked >= 0)
				this.markedOcclusion[marked] = [name, markOcclusion(parked.mesh)];
		}
		for (const drawn of this.derelictMeshes.values())
			rebuildAuthoredStandIn(
				drawn.root,
				(id) => buildDerelictMesh(id),
				() => disposeDerelict(drawn.root),
			);
	}

	/** Queue readiness includes current-system mesh refreshes, not an elapsed delay. */
	modelsSettled(): boolean {
		return (
			models.settled(this.currentModelIds()) &&
			!this.interiorRefresh &&
			!this.fieldRefresh &&
			this.lateDetailSettled()
		);
	}
	lateDetailSettled(): boolean {
		for (const station of this.stationVisuals.values())
			if (station.detail === "full" && station.lateDetail?.attached === false)
				return false;
		return true;
	}
	lateDetailFailure(): string | undefined {
		for (const station of this.stationVisuals.values())
			if (station.lateDetail?.failure)
				return String(station.lateDetail.failure);
		return undefined;
	}
	private currentModelIds(): ModelId[] {
		this.ensureTrafficActors();
		return systemModelIds(
			this.world.system,
			[
				...this.trafficCandidates().map((a) => a.hullId),
				...(this.tenderMesh.parent ? [RELAY_TENDER_HULL_ID] : []),
				...this.fleet.map((p) => p.mesh.userData.hullId as HullId),
				...Array.from(
					this.derelictMeshes.values(),
					(d) => d.root.userData.hullId as HullId,
				),
			],
			this.flownHull,
		);
	}
	/** Derive the complete destination roster before arrival, from seeded contents. */
	private nextModelIds(): ModelId[] {
		const next = this.nextHop();
		if (!next) return [];
		const contentsFor = (index: number) => this.trafficContentsFor(index);
		return systemModelIds(
			makeSystem(next, this.world.gameTime),
			trafficRosterHulls(this.world.galaxy, next.index, contentsFor),
			this.flownHull,
		);
	}
	startModelQueue(): void {
		models.prioritize(this.currentModelIds(), this.nextModelIds());
		void this.refreshFields();
	}
	/** Install callbacks always inspect live caches; a jump never waits for them. */
	async modelInstalled(id: ModelId): Promise<void> {
		if (id === "cockpit/miner") this.syncCabin();
		else if (isAuthoredHullModel(id)) this.refreshAuthoredHulls();
		else if (id === "interiors") await this.refreshInteriorMeshes();
		else if (id === "asteroids") await this.refreshFields();
		else if (id === "coriolis")
			await this.refreshAuthoredStations("trade", "a");
		else if (id.startsWith("trade/"))
			await this.refreshAuthoredStations("trade", id.split("/")[1]);
		else if (id.startsWith("shipyard/"))
			await this.refreshAuthoredStations("shipyard", id.split("/")[1]);
		else if (id.startsWith("refinery/"))
			await this.refreshAuthoredStations("refinery", id.split("/")[1]);
		else if (id.startsWith("outpost/"))
			await this.refreshAuthoredStations("outpost", id.split("/")[1]);
	}
	/** A background load failed for good: the field rocks fall back to plain
	 *  procedural shapes, never to points alone (node #968). */
	async modelFailed(id: ModelId): Promise<void> {
		if (id === "asteroids") await this.refreshFields();
	}

	/** One draw per field of the current system, built with the system and
	 *  disposed with it (node #968). Shapes arrive later, in `refreshFields`. */
	private fieldDraws: FieldDraw[] = [];
	/** The current system's field draws, for probes. */
	get fields(): readonly FieldDraw[] {
		return this.fieldDraws;
	}
	private fieldRefresh?: Promise<void>;
	/** The authored shapes were fetched but would not become a batch. */
	private fieldShapesFailed = false;
	/** Bumped by every build and teardown, so a slice in flight for a system
	 *  already left installs nothing into the next one. */
	private fieldEpoch = 0;
	private readonly fieldBuffer = new THREE.Vector2();
	private readonly fieldLook = new THREE.Vector3();
	private buildFields(): void {
		this.disposeFields();
		const { record, contents } = this.world.system;
		for (const plan of systemFields(record, contents)) {
			const draw = new FieldDraw(plan, fieldRocks(record, plan));
			this.nearScene.add(draw.root);
			this.fieldDraws.push(draw);
		}
	}
	private disposeFields(): void {
		this.fieldEpoch++;
		for (const draw of this.fieldDraws) draw.dispose();
		this.fieldDraws = [];
	}
	/** Give every field without meshes the shapes its model state allows:
	 *  authored once the GLB is installed, the plain stand-in once it failed,
	 *  none (points only) while it is still on its way. */
	private refreshFields(): Promise<void> {
		if (this.fieldRefresh) return this.fieldRefresh;
		if (!this.fieldsWantMeshes()) return Promise.resolve();
		const run = this.installFieldMeshes().finally(() => {
			if (this.fieldRefresh === run) this.fieldRefresh = undefined;
		});
		return (this.fieldRefresh = run);
	}
	private fieldsWantMeshes(): boolean {
		const state = models.state("asteroids");
		return (
			(state === "installed" || state === "failed") &&
			this.fieldDraws.some((d) => !d.meshesInstalled)
		);
	}
	/** One pass per system: a jump during a slice ends the pass for the system
	 *  left, and the loop goes round again for the one arrived in. */
	private async installFieldMeshes() {
		while (this.fieldsWantMeshes()) {
			const epoch = this.fieldEpoch;
			const live = () => epoch === this.fieldEpoch;
			let shapes =
				models.state("asteroids") === "installed" && !this.fieldShapesFailed
					? authoredRockShapes()
					: undefined;
			let kind: "authored" | "standin" = "authored";
			if (!shapes) {
				// A failed load, or an install the loader reports without shapes.
				kind = "standin";
				shapes = await runInteriorSlices(buildStandInRocks(), { live });
			}
			if (!shapes) continue;
			for (const draw of this.fieldDraws) {
				if (!live()) break;
				try {
					await draw.install(shapes, kind, nextInteriorFrame, live, (mesh) =>
						this.warmFieldBatch(mesh, shapes, live),
					);
				} catch (error) {
					// The authored batch would not build or compile here: draw the
					// plain rocks instead, never points alone.
					console.warn("asteroids: batch install failed; plain rocks", error);
					this.fieldShapesFailed = true;
					break;
				}
			}
			if (this.fieldShapesFailed && kind === "authored") continue;
			if (live() && this.fieldDraws.some((d) => !d.meshesInstalled)) return;
		}
	}
	/** Compile the batch's program and upload its maps while it is hidden, one
	 *  step per frame, so the swap from points is not the frame that pays for
	 *  them (#953 measured a 70 ms first frame). The composer target is the one
	 *  gameplay renders into, so the same program variant is built. */
	private async warmFieldBatch(
		mesh: THREE.BatchedMesh,
		shapes: { textures: THREE.Texture[] },
		live: () => boolean,
	) {
		const target = this.renderer.getRenderTarget();
		for (const texture of shapes.textures) {
			this.renderer.initTexture(texture);
			await nextInteriorFrame();
			if (!live()) return;
		}
		try {
			this.renderer.setRenderTarget(this.composer.renderTarget1);
			await compileWhenReady(
				this.renderer,
				mesh,
				this.nearCamera,
				this.nearScene,
			);
		} finally {
			this.renderer.setRenderTarget(target);
		}
		await nextInteriorFrame();
	}
	private fieldGateInput(): FieldGateInput {
		let level0Rocks = 0;
		for (const draw of this.fieldDraws)
			if (draw.root.visible) level0Rocks += draw.perLevel[0];
		return { level0Rocks, quality: this.settings.value.quality };
	}

	private updateFields(camPos: Vec3): void {
		if (!this.fieldDraws.length) return;
		const quality = this.settings.value.quality;
		const pxPerRadian = pxPerRadianFor(
			this.renderer.getDrawingBufferSize(this.fieldBuffer).y,
			this.nearCamera.fov,
		);
		const look = this.nearCamera.getWorldDirection(this.fieldLook);
		const forward = { x: look.x, y: look.y, z: look.z };
		for (const draw of this.fieldDraws)
			draw.update({
				gameTime: this.world.gameTime,
				camera: camPos,
				pxPerRadian,
				forward,
				quality,
				shadows: LIGHT_RIG.quality[quality].shadows,
			});
	}

	/** Compatibility handles for existing probes; every load uses the same queue. */
	loadAuthoredHullsAfterBoot(): Promise<void> {
		return models.wait(AFTER_BOOT_HULL_IDS);
	}

	private readonly interiorPresentations = new Map<
		string,
		{
			group: THREE.Object3D;
			lods: InteriorLods;
			lamps: THREE.PointLight[];
			release: (() => void)[];
		}
	>();
	private registerInteriorPresentation(id: string, station: StationMesh): void {
		this.interiorPresentations.get(id)?.release.forEach((undo) => undo());
		this.interiorPresentations.delete(id);
		const group = station.root.getObjectByName("authored-interior");
		if (!group) return;
		const lamps: THREE.PointLight[] = [];
		group.traverse((o) => {
			if (o instanceof THREE.PointLight) lamps.push(o);
		});
		for (const lamp of lamps) lamp.layers.set(UNCOUNTED_LIGHT_LAYER);
		while (this.interiorFloodPool.length < lamps.length) {
			const copy = new THREE.PointLight(0xffffff, 0);
			copy.name = `interior-flood-pool:${this.interiorFloodPool.length}`;
			this.nearScene.add(copy);
			this.interiorFloodPool.push(copy);
		}
		this.interiorPresentations.set(id, {
			group,
			lods: group.userData.interiorLods,
			lamps,
			// The fixed near-scene pool owns its cabin mirrors for this Game.
			// Bay registration adds no lights or shader variants to either scene.
			release: [],
		});
	}
	private interiorWarningShown = false;
	private warnInteriorFailure(error: unknown): void {
		if (this.interiorWarningShown) return;
		this.interiorWarningShown = true;
		console.warn(
			"station interiors: background load failed; keeping procedural bays",
			error,
		);
	}
	get interiorModelsSettled(): boolean {
		return models.settled(["interiors"]) && !this.interiorRefresh;
	}
	loadInteriorsAfterBoot(): Promise<void> {
		return models.wait(["interiors"]);
	}

	private interiorRefresh?: Promise<void>;
	private refreshInteriorMeshes(): Promise<void> {
		if (this.interiorRefresh) return this.interiorRefresh;
		return (this.interiorRefresh = this.installInteriorMeshes().finally(() => {
			this.interiorRefresh = undefined;
		}));
	}
	private async installInteriorMeshes(): Promise<void> {
		// Re-read the live map after each slice. A jump never waits for an old
		// system's assembly and its disposed roots never receive the finished kit.
		for (const [id, station] of this.stationVisuals) {
			if (
				!(await refreshStationInteriorKitAsync(
					station.root,
					() => this.stationVisuals.get(id) === station,
					(kit, live) => this.warmInteriorKit(kit, live),
				))
			)
				continue;
			station.accessories.length = 0;
			station.root.traverse((o) => {
				if (o.userData.minDetail) station.accessories.push(o);
			});
			setStationDetail(station, station.detail);
			this.registerInteriorPresentation(id, station);
		}
		for (let i = this.markedOcclusion.length - 1; i >= 0; i--)
			if (this.markedOcclusion[i][0].startsWith("station-"))
				this.markedOcclusion.splice(i, 1);
		for (const station of this.stationVisuals.values())
			this.markedOcclusion.push([
				`station-${station.type}`,
				markOcclusion(station.root),
			]);
	}
	/** Compile fitting programs off-scene, one mesh at a time, while the
	 * procedural bay keeps drawing. The composer target selects the same
	 * output-colour variant as gameplay; restore it before yielding.
	 */
	private async warmInteriorKit(kit: THREE.Group, live: () => boolean) {
		const meshes: THREE.Mesh[] = [];
		kit.traverse((o) => {
			if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
			if (o instanceof THREE.PointLight) o.layers.set(UNCOUNTED_LIGHT_LAYER);
		});
		markOcclusion(kit);
		let sliceStart = performance.now();
		for (const mesh of meshes) {
			if (!live()) return;
			const target = this.renderer.getRenderTarget();
			let compiled: Promise<void>;
			try {
				this.renderer.setRenderTarget(this.composer.renderTarget1);
				compiled = compileWhenReady(
					this.renderer,
					mesh,
					this.nearCamera,
					this.nearScene,
				);
			} finally {
				this.renderer.setRenderTarget(target);
			}
			await compiled;
			if (performance.now() - sliceStart >= INTERIOR_SLICE_MS) {
				await nextInteriorFrame();
				sliceStart = performance.now();
			}
		}
	}
	get shipyardModelsSettled(): boolean {
		return models.settled(SHIPYARD_MODELS);
	}
	loadShipyardsAfterBoot(): Promise<void> {
		return models.wait(SHIPYARD_MODELS);
	}
	get refineryModelsSettled(): boolean {
		return models.settled(REFINERY_MODELS);
	}
	loadRefineriesAfterBoot(): Promise<void> {
		return models.wait(REFINERY_MODELS);
	}
	get outpostModelsSettled(): boolean {
		return models.settled(OUTPOST_MODELS);
	}
	loadOutpostsAfterBoot(): Promise<void> {
		return models.wait(OUTPOST_MODELS);
	}

	/**
	 * Rebuild every drawn station of `type` and `form` from its installed
	 * model (the shipyards, node #818; the refineries, node #819; the outposts,
	 * nodes #1031 and #1032). The new
	 * mesh compiles off-scene first and replaces the old one only if the
	 * station is still the one drawn; a jump during the compile ends the
	 * refresh, since the new system was built with whatever had installed.
	 * When a station was replaced, occlusion marks and interior kits are redone
	 * for the whole system, as an interior install redoes them.
	 */
	private async refreshAuthoredStations(
		type: "trade" | "shipyard" | "refinery" | "outpost",
		form: string,
	): Promise<void> {
		const system = this.world.system;
		let replaced = false;
		for (const body of system.bodies) {
			if (this.world.system !== system) return;
			if (body.kind !== "station") continue;
			const station = stationOf(system, body.id);
			if (station.type !== type || station.formId !== form) continue;
			const previous = this.stationVisuals.get(body.id);
			// Built after the install (a home station, a later jump): already
			// the authored model.
			if (
				!previous ||
				isAuthoredStation(previous.root) ||
				previous.root.getObjectByName("industrial-coriolis-exterior")
			)
				continue;
			const live = () => this.stationVisuals.get(body.id) === previous;
			const built = buildStationMesh(station, body.color);
			built.root.name = body.id;
			paintNameplates(built, this.nameOfStation(body.id));
			await this.warmInteriorKit(built.root, live);
			if (live()) await this.prewarmStationPrograms(built.root);
			if (!live()) {
				built.dispose();
				continue;
			}
			previous.root.removeFromParent();
			previous.dispose();
			this.stationVisuals.set(body.id, built);
			this.meshes.set(body.id, built.root);
			this.setLayer(body, this.layers.get(body.id) ?? "far");
			this.registerInteriorPresentation(body.id, built);
			replaced = true;
		}
		// The interior install's own pass, not `refreshInteriorMeshes`: that one
		// marks the interiors settled, and a yard installed while the interior
		// download is still running would then report a kit that has not come.
		if (replaced && this.world.system === system)
			await this.installInteriorMeshes();
	}

	/**
	 * An authored shipyard's programs in all three layers, before it is first
	 * drawn in any (node #818). Its materials are its own variants — a lightmap
	 * read through a second UV set — and a station is drawn in the far, the
	 * approach or the near scene, each with its own lights; a scene compiles only
	 * what is in it, so without this the yard compiled on the band crossing that
	 * first brought it into a layer (`probe-planet-surfaces`: two programs on
	 * the walk). Async, into the composer's target, as the relief warm-up is.
	 */
	private async prewarmStationPrograms(root: THREE.Object3D): Promise<void> {
		for (const [scene, camera] of [
			[this.farScene, this.farCamera],
			[this.approachScene, this.approachCamera],
			[this.nearScene, this.nearCamera],
		] as const) {
			const target = this.renderer.getRenderTarget();
			let compiled: Promise<unknown>;
			try {
				this.renderer.setRenderTarget(this.composer.renderTarget1);
				compiled = compileWhenReady(this.renderer, root, camera, scene);
			} finally {
				this.renderer.setRenderTarget(target);
			}
			await compiled;
		}
	}
	/** Every drawn authored shipyard's programs, after a system is built. */
	private async prewarmShipyardPrograms(): Promise<void> {
		for (const station of [...this.stationVisuals.values()])
			if (isAuthoredStation(station.root))
				await this.prewarmStationPrograms(station.root);
	}

	/** Sharing a card waits for the authored kit, even after a background failure. */
	private async openPostcardWithModels(): Promise<void> {
		const ids = this.currentModelIds();
		const view = loadingPanel("postcard models");
		view({ kind: "loading", fraction: null });
		await models.wait(ids);
		const failed = ids.filter((id) => models.state(id) === "failed");
		if (failed.length) {
			await requireModels(failed, view);
		}
		view({ kind: "done" });
		this.postcardPanel?.open();
	}

	/**
	 * Make `hull` the flown hull now (#583 D2): handling and envelope follow
	 * `flownHull`, the condition is a whole ship of it, and the mesh is
	 * rebuilt in place.
	 *
	 * A whole condition, because #556 ruled nothing about carrying damage
	 * across a trade-in and a new hull is a new hull. The old mesh is disposed
	 * and its occlusion record replaced rather than appended, so the list
	 * `probe-occlusion` reads still has one `ship` row.
	 */
	private setFlownHull(hull: HullId): void {
		// The charge is the new hull's full `chargeAu`, as docking gives — set
		// here, where the hull takes over, so a hull waiting for the launch
		// (D10) does not lend the old one its charge while it is still flown.
		this.chargeAu = HULL_SPECS[hull].chargeAu;
		if (hull === this.flownHull) return;
		this.flownHull = hull;
		this.condition = this.flownFullCondition();
		const old = this.shipMesh;
		const mesh = buildShipMesh(hull, HULL_SPECS[hull].variant).root;
		measureMuzzles(hull, HULL_SPECS[hull].variant, mesh);
		this.fitShipExterior(mesh);
		this.mountVentPlumes(mesh, hull);
		mesh.name = "ship";
		mesh.position.copy(old.position);
		mesh.quaternion.copy(old.quaternion);
		mesh.visible = old.visible;
		old.removeFromParent();
		disposeSubtree(old);
		this.shipMesh = mesh;
		this.recordOcclusion("ship", markOcclusion(mesh));
		this.nearScene.add(mesh);
		this.syncCabin();
		if (installedGame === this) this.startModelQueue();
	}

	/**
	 * A hull the shipyard just sold, handed to the ship (#556 D7, D10).
	 *
	 * The hull goes into the berth `deliverHull` picks — the one it was bought
	 * in when it fits — or, with no free berth that fits, it waits for the
	 * next launch and the ship stays the old hull in the old berth until then.
	 */
	private receiveHull(hull: HullId): void {
		this.conductor.markFirst("hull-bought");
		const stationId = this.dock.stationId;
		const berthId = this.dock.berthId;
		if (this.dock.phase !== "docked" || !stationId || !berthId) {
			this.hullOnLaunch = null;
			this.setFlownHull(hull);
			return;
		}
		const delivery = deliverHull(
			this.interiorOf(stationId),
			berthId,
			HULL_SPECS[hull].env,
			this.occupiedAt(stationId),
			this.world.gameTime,
		);
		if (delivery.kind === "on-launch") {
			this.hullOnLaunch = hull;
			return;
		}
		if (delivery.berthId !== berthId) {
			this.dock = { ...this.dock, berthId: delivery.berthId };
			const state = this.dockingStates.get(stationId);
			if (state)
				this.dockingStates.set(stationId, {
					...state,
					berthId: delivery.berthId,
				});
		}
		this.hullOnLaunch = null;
		this.setFlownHull(hull);
	}

	private openPlayerTrafficEvent(
		stationId: string,
		kind: TrafficArbitrationEvent["kind"],
		fromS: number,
		movement?: "arrival" | "launch",
		hull?: HullEnvelope,
	) {
		if (
			this.trafficPlayerTimeline.some(
				(event) =>
					event.stationId === stationId &&
					event.kind === kind &&
					event.toS === Number.POSITIVE_INFINITY,
			)
		)
			return;
		this.trafficPlayerTimeline.push({
			stationId,
			kind,
			fromS,
			toS: Number.POSITIVE_INFINITY,
			participant: { kind: "player" },
			...(kind === "lane" ? { committed: true } : {}),
			...(movement ? { movement } : {}),
			...(hull ? { hull } : {}),
		});
	}

	private closePlayerTrafficEvent(
		stationId: string,
		kind: TrafficArbitrationEvent["kind"],
	) {
		for (let i = this.trafficPlayerTimeline.length - 1; i >= 0; i--) {
			const event = this.trafficPlayerTimeline[i];
			if (
				event.stationId === stationId &&
				event.kind === kind &&
				event.toS === Number.POSITIVE_INFINITY
			) {
				event.toS = this.world.gameTime;
				return;
			}
		}
	}

	/** Retain exactly the event horizon the pure current/previous-visit replay can read. */
	private pruneTrafficTimelines(gameTime: number) {
		let oldestReplayS = gameTime;
		for (const actor of this.trafficCandidates()) {
			const schedule = trafficScheduleAt(actor, gameTime);
			const departureAtS =
				schedule.desired === "away"
					? schedule.boundaryS
					: schedule.boundaryS - actor.schedule.awayS;
			oldestReplayS = Math.min(
				oldestReplayS,
				departureAtS - actor.schedule.cycleS,
			);
		}
		for (let i = this.trafficPlayerTimeline.length - 1; i >= 0; i--)
			if (this.trafficPlayerTimeline[i].toS < oldestReplayS)
				this.trafficPlayerTimeline.splice(i, 1);
		for (let i = this.trafficCarrierTimeline.length - 1; i >= 0; i--)
			if (this.trafficCarrierTimeline[i].toS < oldestReplayS)
				this.trafficCarrierTimeline.splice(i, 1);
	}

	/** Record or extend the physical lane interval a Carrier has already won. */
	private recordCarrierTrafficLane(
		projection: SystemTrafficProjection,
		toS: number,
	): TrafficArbitrationEvent | null {
		if (
			!projection.terminalStationId ||
			projection.laneStartedAtS === null ||
			(projection.phase !== "departing" && projection.phase !== "arriving")
		)
			return null;
		const movement = projection.phase === "departing" ? "launch" : "arrival";
		let existing: TrafficArbitrationEvent | undefined;
		for (let i = this.trafficCarrierTimeline.length - 1; i >= 0; i--) {
			const candidate = this.trafficCarrierTimeline[i];
			if (
				candidate.stationId === projection.terminalStationId &&
				candidate.participant.kind === "carrier" &&
				candidate.participant.key === projection.key &&
				candidate.movement === movement &&
				candidate.fromS === projection.laneStartedAtS
			) {
				existing = candidate;
				break;
			}
		}
		if (existing) {
			existing.toS = Math.max(existing.toS, toS);
			return existing;
		}
		const event: TrafficArbitrationEvent = {
			stationId: projection.terminalStationId,
			kind: "lane",
			fromS: projection.laneStartedAtS,
			toS,
			participant: { kind: "carrier", key: projection.key },
			movement,
			committed: true,
		};
		this.trafficCarrierTimeline.push(event);
		return event;
	}

	private disposeTrafficPresentation() {
		for (const rift of this.trafficRifts.values()) {
			rift.object.removeFromParent();
			disposeSubtree(rift.object);
		}
		this.trafficRifts.clear();
		this.trafficJumpSounds.clear();
		for (const contact of this.trafficContacts.values())
			this.unregisterContact(contact);
		for (const mesh of this.trafficMeshes.values()) {
			this.npcPlumes.forget(mesh);
			mesh.removeFromParent();
			disposeSubtree(mesh);
		}
		this.trafficContacts.clear();
		this.trafficMeshes.clear();
		this.trafficSweptEnds.clear();
		this.killExplosions.clear();
	}

	/** Reset presentation and transient authority when its system changes. */
	private clearTrafficPresentation() {
		this.disposeTrafficPresentation();
		this.trafficEngagements.clear();
		this.trafficRoutes.length = 0;
		this.trafficPlayerTimeline.length = 0;
		this.trafficCarrierTimeline.length = 0;
		this.trafficCruiseCache.clear();
		this.trafficLanePointArrivalCache.clear();
		this.trafficBerthCache.clear();
		this.trafficColdActors.clear();
		this.trafficWarmIndex = 0;
		this.playerLaneRequests.clear();
		this.launchHold = null;
		this.berthOccupancy.clear();
		this.trafficTick = Number.NaN;
		this.trafficProjectionAtS = Number.NaN;
		this.trafficPreviousRoutes.clear();
		this.trafficPreviousProjectionAtS = Number.NaN;
		this.leg.selectableCache = null;
		this.markerLabels.reset();
	}

	private trafficHomeRecord(actor: Pick<TrafficActor, "key">) {
		return trafficIdentityRecord(
			this.world.galaxy,
			actor.key,
			this.world.system.record,
		);
	}
	private trafficContentsFor(index: number) {
		let contents = this.trafficContentsCache.get(index);
		if (!contents) {
			const record = this.world.galaxy.systems.find((r) => r.index === index);
			if (!record) throw new Error(`Traffic system ${index} missing`);
			contents = generateContents(record);
			this.trafficContentsCache.set(index, contents);
		}
		return contents;
	}
	private trafficCandidateHomes?: TrafficActor[];
	private trafficCandidateInbound?: TrafficActor[];
	private trafficCombined: TrafficActor[] = [];
	private trafficByKey = new Map<CarrierKey, TrafficActor>();
	private trafficCandidates(): TrafficActor[] {
		// System entry replaces the roster arrays. Reference checks also allow
		// isolated browser fixtures to replace a roster without stale candidates.
		if (
			this.trafficCandidateHomes !== this.trafficActors ||
			this.trafficCandidateInbound !== this.trafficInbound
		) {
			this.trafficCandidateHomes = this.trafficActors;
			this.trafficCandidateInbound = this.trafficInbound;
			this.trafficCombined = [
				...this.trafficActors,
				...this.trafficInbound,
			].sort((a, b) => compareCarrierKeys(a.key, b.key));
			this.trafficByKey = new Map(
				this.trafficCombined.map((actor) => [actor.key, actor]),
			);
		}
		return this.trafficCombined;
	}
	private trafficVoyages(actor: TrafficActor, atS: number) {
		const plan = this.trafficHaulers.get(actor.key);
		if (!plan) return undefined;
		return routeVoyages(
			this.world.galaxy,
			plan,
			this.world.system.record.index,
			atS,
			(i) => this.trafficContentsFor(i),
			this.trafficPreviousRoutes.get(actor.key)?.visitAwayOrdinal,
			haulerAvailability(
				plan.actor,
				this.commerceWorld.galaxies[this.world.system.record.galaxy],
				atS,
			).rejoinsAtS,
		);
	}
	private shipmentLossAllowed(
		...[binding, pos]: Parameters<ShipmentLossGuard>
	) {
		if (
			binding.galaxy !== this.world.system.record.galaxy ||
			binding.system !== this.world.system.record.index
		)
			return true;
		if (
			this.trafficEngagements.has(binding.key) ||
			this.trafficContacts.has(binding.key)
		)
			return false;
		if (length(sub(pos, this.world.ship.pos)) <= TRAFFIC_DEMATERIALIZE_KM)
			return false;
		const actor = this.trafficActorByKey(binding.key);
		if (!actor) return false;
		const pose = replayMissingShipment(
			this.world.system.record,
			actor,
			binding,
			binding.lossAtS,
		);
		return poseMatchesBinding(pose, binding);
	}

	private worldAtClock(): WorldState {
		return advanceTo(
			this.commerceWorld,
			this.world.gameTime,
			undefined,
			(binding, pos) => this.shipmentLossAllowed(binding, pos),
		);
	}

	private advanceShipmentClock() {
		const now = this.world.gameTime;
		const due = this.commerceWorld.galaxies.some(({ missingShipments }) =>
			missingShipments.some((row) => {
				if (row.phase === "scheduled") return row.binding.lossAtS <= now;
				if (advanceIncident(row, now) !== row) return true;
				return shortagePending(row) && shortageDueAtS(row.binding) <= now;
			}),
		);
		if (due) this.adoptWorld(this.worldAtClock());
	}

	private stepShipmentClues() {
		const { galaxy, index: system } = this.world.system.record;
		const row = openShipmentIn(this.commerceWorld.galaxies[galaxy], system);
		if (!row?.loss || row.identifiedAtS !== undefined) return;
		const at = this.world.gameTime;
		if (this.dock.phase === "docked" && this.dock.stationId) {
			const docked = { galaxy, system, stationId: this.dock.stationId };
			if (!row.observations.some((o) => o.channel === "report"))
				this.adoptWorld(
					recordDestinationReport(this.commerceWorld, docked, at),
				);
			return;
		}
		if (this.dock.phase !== "flying" || this.trafficContacts.size === 0) return;
		if (row.observations.some((o) => o.channel === "relay")) return;
		const carriers = this.trafficActors.filter(
			(a) => a.vocation === "local" && this.trafficContacts.has(a.key),
		);
		const before = this.commerceWorld;
		this.adoptWorld(
			recordCarrierRelay(before, { galaxy, system, carriers }, at),
		);
		if (this.commerceWorld === before) return;
		this.consoleNotify("message", "hail");
	}

	private shipmentHandovers = new ShipmentHandoverQueue();

	private shipmentPort(): ShipmentPort | null {
		if (this.dock.phase !== "docked" || !this.dock.stationId) return null;
		const { galaxy, index: system } = this.world.system.record;
		const stationId = this.dock.stationId;
		return {
			galaxy,
			system,
			stationId,
			hostile:
				this.berthClosed(stationId) || this.dockingStateOf(stationId).hostile,
		};
	}

	private shipmentHoldT(): number {
		return commanderHold(
			this.commander,
			custodyTonnesAboard(this.requests, this.commerceWorld),
		).capacityT;
	}

	private stepShipmentHandoff() {
		const port = this.shipmentPort();
		const at = this.world.gameTime;
		if (!port) {
			this.shipmentHandovers.nextRescue(this.commerceWorld, null, at);
			return;
		}
		for (const [galaxy, env] of this.commerceWorld.galaxies.entries()) {
			if (
				env.missingShipments.some(
					(row) => row.items.cargo.state === "held" && !row.claim,
				)
			)
				this.adoptWorld(
					quoteShipmentClaim(this.commerceWorld, galaxy, port, at, () =>
						this.shipmentHoldT(),
					),
				);
		}
		const rescue = this.shipmentHandovers.nextRescue(
			this.commerceWorld,
			port,
			at,
		);
		if (rescue) void this.commitShipmentHandover(rescue);
	}

	private sayShipmentHandover(message: string) {
		this.adopt(
			"settlement",
			{ holdings: this.holdings(), world: this.commerceWorld },
			{ hullChanged: null, message, readied: false },
		);
	}

	private async commitShipmentHandover(transfer: ShipmentTransfer) {
		const store = this.saveStore;
		if (!store) {
			this.sayShipmentHandover(
				"Saving is unavailable here; nothing was handed over.",
			);
			return;
		}
		try {
			const saved = this.shipmentHandovers.write(transfer, () =>
				store.commit({
					txSeq: this.txSeq,
					checkpoint: this.commanderRecord().dockedAt !== null,
					apply: (envelope) => handOverEnvelope(envelope, transfer),
					adopt: (committed) => {
						this.txSeq = committed.commander.txSeq;
						this.adoptHoldings(
							applyHoldEvent(this.holdings(), this.worldAtClock(), {
								kind: "shipment",
								transfer,
								at: committed.world.gameTime,
							}),
						);
					},
				}),
			);
			this.sayShipmentHandover("Saving the handover…");
			const outcome = await saved;
			if (outcome !== "committed")
				this.sayShipmentHandover(
					outcome === "uncertain"
						? "The save has not answered yet. Nothing more is written until it does."
						: "Save failed. Nothing was handed over. Retry when ready.",
				);
		} catch (error) {
			this.sayShipmentHandover(
				`${error instanceof Error ? error.message : String(error)} Nothing was handed over.`,
			);
		} finally {
			this.updateCockpit();
		}
	}

	private shipmentQuotes = new Map<string, VisitedShipmentQuote>();
	private shipmentSelections = new Map<string, Ladder[]>();
	private shipmentInput(): ShipmentInvestigationInput {
		const { galaxy, index: system } = this.world.system.record;
		const stationId = this.dock.phase === "docked" ? this.dock.stationId : null;
		if (
			stationId &&
			this.stationConsoleTab === "Market" &&
			this.headLook === "forward"
		) {
			const screen = this.stationConsoleState();
			for (const q of screen?.market ?? []) {
				if (q.listed && q.buyCr !== undefined && q.quantity !== undefined) {
					const key = JSON.stringify([
						galaxy,
						system,
						stationId,
						q.commodity.name,
					]);
					this.shipmentQuotes.set(key, {
						galaxy,
						system,
						stationId,
						good: q.commodity.name,
						buyCr: q.buyCr,
						stock: q.quantity,
						source: "own docked market",
						atS: Math.floor(this.world.gameTime),
					});
				}
			}
		}
		return {
			world: this.commerceWorld,
			galaxy,
			system,
			stationId,
			ladders: this.ladders,
			quotes: [...this.shipmentQuotes.values()],
			selected: this.shipmentSelections,
		};
	}
	private shipmentLeadCache: {
		world: WorldState;
		key: string;
		leads: ShipmentReport[];
	} | null = null;
	private currentShipmentReports(): ShipmentReport[] {
		const { galaxy, index: system } = this.world.system.record;
		const stationId = this.dock.phase === "docked" ? this.dock.stationId : null;
		const input = this.shipmentInput();
		const key = JSON.stringify([
			galaxy,
			system,
			stationId,
			Math.floor(this.world.gameTime),
			rungsOf(this.ladders),
			[...this.shipmentSelections],
			input.quotes,
		]);
		const cached = this.shipmentLeadCache;
		if (cached?.world === this.commerceWorld && cached.key === key)
			return cached.leads;
		const leads = shipmentReports(input);
		this.shipmentLeadCache = { world: this.commerceWorld, key, leads };
		return leads;
	}

	private ensureTrafficActors() {
		const index = this.world.system.record.index;
		if (this.trafficSystemIndex === index) return;
		this.clearTrafficPresentation();
		this.trafficSystemIndex = index;
		this.trafficContentsCache.clear();
		this.trafficContentsCache.set(index, this.world.system.contents);
		const contentsFor = (i: number) => this.trafficContentsFor(i);
		const homePlans = buildHaulerPlans(this.world.galaxy, index, contentsFor);
		const inboundPlans = inboundCandidates(
			this.world.galaxy,
			index,
			contentsFor,
		);
		const plans = [...homePlans, ...inboundPlans];
		this.trafficHaulers.clear();
		for (const plan of plans)
			if (plan.vocation === "hauler")
				this.trafficHaulers.set(plan.actor.key, plan);
		this.trafficActors = homePlans.map((p) => p.actor);
		this.trafficInbound = inboundPlans.map((p) => p.actor);
		this.trafficCandidates();
		this.adoptWorld(
			reserveMissingShipment(
				this.worldAtClock(),
				this.world.system.record,
				this.trafficActors,
			),
		);
		// Before the first scheduled departure is the only parked state the
		// base schedule proves without replaying a physical visit. A later
		// `desired: parked` boundary is only intent: a delayed outbound trip may
		// still be away, so presenting it at home would invent both a ship and
		// an occupied berth until authority finishes warming.
		for (const actor of this.trafficActors)
			if (this.world.gameTime < actor.schedule.departureAtS)
				this.trafficColdActors.add(actor.key);
		this.refreshColdTraffic(this.world.gameTime);
	}

	/** Keep parked ships attached to their moving stations until hand-off: the
	 *  roster's cold carriers, and the diverted ones sitting out their repairs. */
	private refreshColdTraffic(gameTime: number, projectionSystem?: System) {
		this.trafficRoutes.length = 0;
		this.berthOccupancy.clear();
		this.trafficPreviousRoutes.clear();
		this.trafficPreviousProjectionAtS = Number.NaN;
		this.trafficProjectionAtS = gameTime;
		const system =
			projectionSystem ?? makeSystem(this.world.system.record, gameTime);
		for (const projection of this.divertedProjections(gameTime, system)) {
			this.trafficRoutes.push(projection);
			this.holdBerth(projection);
		}
		for (const actor of this.flyingTraffic()) {
			if (!this.trafficColdActors.has(actor.key)) continue;
			const projection = projectParkedTrafficActor({
				actor,
				gameTime,
				projectionSystem: system,
			});
			if (!projection.berthId) continue;
			this.trafficRoutes.push(projection);
			this.holdBerth(projection);
		}
	}

	/** One projection's berth, held at the station it is standing at, named for
	 *  whoever has to remember it.
	 *
	 *  `into` is the map the caller is dealing berths from: the saved one, or the
	 *  one a live authority tick is working through. There is one rule because
	 *  there is one fact — the berth a carrier is *drawn* in is the berth it
	 *  *holds* — and a rule dealt out of two copies is a rule that drifts. */
	private holdBerth(
		projection: SystemTrafficProjection,
		into: Map<string, ReadonlySet<string>> = this.berthOccupancy,
	): string | null {
		const stationId = projection.terminalStationId;
		if (!projection.berthId || !stationId) return null;
		const held = new Set(into.get(stationId) ?? EMPTY_BERTHS);
		held.add(projection.berthId);
		into.set(stationId, held);
		return this.berthHoldKey(stationId, projection.berthId);
	}

	/** A berth named by the station it is in. Two holders of one berth have to
	 *  be able to say so, and the name is how a set answers that. */
	private berthHoldKey(stationId: string, berthId: string): string {
		return `${stationId}/${berthId}`;
	}

	/** Advance generated Traffic authority at the simulation boundary. */
	private updateTrafficAuthority() {
		this.advanceShipmentClock();
		this.ensureTrafficActors();
		const tick = Math.floor(this.world.gameTime * 10 + 1e-8);
		if (this.trafficWarmIndex < this.trafficCandidates().length) {
			const projectionSystem = makeSystem(this.world.system.record, tick / 10);
			this.refreshColdTraffic(tick / 10, projectionSystem);
			// Four equal slices share one 100-tick frame ceiling. Finishing a cheap
			// actor advances immediately instead of suppressing every Carrier for at
			// least one whole frame per roster entry.
			for (
				let slice = 0;
				slice < 4 && this.trafficWarmIndex < this.trafficCandidates().length;
				slice++
			) {
				const actor = this.trafficCandidates()[this.trafficWarmIndex];
				const warmed = projectSystemTrafficAuthority({
					haulerVoyages: this.trafficVoyages(actor, tick / 10),
					record: this.world.system.record,
					actor,
					gameTime: tick / 10,
					playerTimeline: this.trafficPlayerTimeline,
					cruiseCache: this.trafficCruiseCache,
					lanePointArrivalCache: this.trafficLanePointArrivalCache,
					projectionSystem,
					cruiseTickBudget: 25,
				});
				if (!warmed.warmIncomplete) this.trafficWarmIndex++;
			}
			return;
		}
		if (tick !== this.trafficTick) {
			this.trafficTick = tick;
			this.trafficPreviousRoutes.clear();
			for (const route of this.trafficRoutes)
				this.trafficPreviousRoutes.set(route.key, route);
			this.trafficPreviousProjectionAtS = this.trafficProjectionAtS;
			this.trafficProjectionAtS = tick / 10;
			this.trafficRoutes.length = 0;
			this.pruneTrafficTimelines(tick / 10);
			const projectionSystem = makeSystem(this.world.system.record, tick / 10);
			const occupied = new Map<string, Set<string>>();
			for (const [stationId, state] of this.dockingStates) {
				if (!state.berthId) continue;
				const set = occupied.get(stationId) ?? new Set<string>();
				set.add(state.berthId);
				occupied.set(stationId, set);
			}
			const previousBerthByActor = new Map<
				CarrierKey,
				{ stationId: string; berthId: string }
			>();
			for (const route of this.trafficPreviousRoutes.values()) {
				if (!route.berthId) continue;
				const routeActor = this.trafficActorByKey(route.key);
				const stationId =
					route.terminalStationId ??
					(route.phase === "parked-home"
						? routeActor?.homeStationId
						: route.destinationStationId);
				if (!stationId) continue;
				const set = occupied.get(stationId) ?? new Set<string>();
				set.add(route.berthId);
				occupied.set(stationId, set);
				previousBerthByActor.set(route.key, {
					stationId,
					berthId: route.berthId,
				});
			}
			// Berths a diverted carrier is standing in, named so that nothing
			// dealing berths this tick can hand one out again. They are seeded into
			// `occupied` below, and a flying actor's own-berth cleanup must not
			// empty one: the struck ship's schedule still says it is away, so on
			// the tick of the strike the only thing marking that berth as held is
			// this seed, and a visitor already parked there would otherwise be
			// dealt it again with the struck hull drawn in it (sage #387).
			const divertedBerths = new Set<string>();
			const berthHeldByOther = (
				actorKey: CarrierKey,
				own: { stationId: string; berthId: string },
			) =>
				divertedBerths.has(this.berthHoldKey(own.stationId, own.berthId)) ||
				this.dockingStates.get(own.stationId)?.berthId === own.berthId ||
				[...previousBerthByActor].some(
					([key, candidate]) =>
						key !== actorKey &&
						candidate.stationId === own.stationId &&
						candidate.berthId === own.berthId,
				);
			const occupiedWithoutOwnPreviousBerth = (
				actorKey: CarrierKey,
			): ReadonlyMap<string, ReadonlySet<string>> => {
				const own = previousBerthByActor.get(actorKey);
				if (!own || berthHeldByOther(actorKey, own)) return occupied;
				const withoutOwn = new Map<string, ReadonlySet<string>>(occupied);
				const station = new Set(occupied.get(own.stationId) ?? EMPTY_BERTHS);
				station.delete(own.berthId);
				withoutOwn.set(own.stationId, station);
				return withoutOwn;
			};
			const playerTimeline = [
				...this.trafficPlayerTimeline,
				...this.trafficCarrierTimeline,
			];
			for (const [stationId, request] of this.playerLaneRequests)
				playerTimeline.push({
					stationId,
					kind: "lane",
					fromS: request.readyAt,
					toS: tick / 10 + 0.1,
					participant: { kind: "player" },
					movement: request.movement,
				});
			if (
				(this.dock.phase === "arriving" || this.dock.phase === "launching") &&
				this.dock.stationId
			)
				playerTimeline.push({
					stationId: this.dock.stationId,
					kind: "lane",
					fromS: 0,
					toS: tick / 10 + 0.1,
					participant: { kind: "player" },
					movement: this.dock.phase === "launching" ? "launch" : "arrival",
					committed: true,
				});
			const arbitrationTimeline = [...playerTimeline];
			const activeVisitFor = (actorKey: CarrierKey) => {
				const prior = this.trafficPreviousRoutes.get(actorKey);
				return prior &&
					prior.phase !== "parked-home" &&
					prior.visitDepartureAtS !== undefined &&
					prior.visitLaunchReadyAtS !== undefined &&
					prior.visitAwayOrdinal !== undefined
					? {
							departureAtS: prior.visitDepartureAtS,
							launchReadyAtS: prior.visitLaunchReadyAtS,
							awayOrdinal: prior.visitAwayOrdinal,
							homeBerthId: prior.visitHomeBerthId,
							outboundDepartureAtS: prior.visitOutboundDepartureAtS,
							outboundArrivalAtS: prior.visitOutboundArrivalAtS,
							returnDepartureAtS: prior.visitReturnDepartureAtS,
							returnArrivalAtS: prior.visitReturnArrivalAtS,
						}
					: undefined;
			};
			// **A diverted carrier holds its berth before anyone else is dealt
			// one.** Its schedule still says it is away on the leg it was pulled
			// off, so the flying actors would otherwise be handed berths from a
			// catalogue that does not know a ship is standing in one — and one
			// tick of that is two hulls drawn in one berth, with the
			// lower-priority one deleted a frame later. Seeded from the same projection it is
			// drawn with, so the berth it holds and the berth it is seen in are
			// one fact rather than two that have to agree.
			for (const projection of this.divertedProjections(
				tick / 10,
				projectionSystem,
			)) {
				this.trafficRoutes.push(projection);
				const held = this.holdBerth(projection, occupied);
				if (held) divertedBerths.add(held);
			}
			const voyagesByActor = new Map(
				this.flyingTraffic().map((actor) => [
					actor.key,
					this.trafficVoyages(actor, tick / 10),
				]),
			);
			const baselines = this.flyingTraffic().map((actor) => ({
				actor,
				projection: projectSystemTrafficAuthority({
					haulerVoyages: voyagesByActor.get(actor.key),
					record: this.world.system.record,
					actor,
					gameTime: tick / 10,
					playerTimeline: arbitrationTimeline,
					occupiedByStation: occupiedWithoutOwnPreviousBerth(actor.key),
					cruiseCache: this.trafficCruiseCache,
					lanePointArrivalCache: this.trafficLanePointArrivalCache,
					berthCache: this.trafficBerthCache,
					recordBerthAssignments: false,
					projectionSystem,
					activeVisit: activeVisitFor(actor.key),
				}),
			}));
			const orderedActors = baselines.sort((a, b) => {
				const turn = (row: (typeof baselines)[number]) =>
					row.projection.laneRequest
						? {
								participant: row.projection.laneRequest.participant,
								readyAt: row.projection.laneRequest.readyAt,
								kind: row.projection.laneRequest.kind,
							}
						: {
								participant: { kind: "carrier" as const, key: row.actor.key },
								readyAt:
									row.projection.queueRequest?.readyAt ??
									Number.POSITIVE_INFINITY,
								kind: "clearance" as const,
							};
				return compareStationTurns(turn(a), turn(b));
			});
			const touchedBerthAssignments = new Set<string>();
			for (const { actor } of orderedActors) {
				const priorRoute = this.trafficPreviousRoutes.get(actor.key);
				const priorBerth = previousBerthByActor.get(actor.key);
				const priorBerthHeldByOther = priorBerth
					? berthHeldByOther(actor.key, priorBerth)
					: false;
				if (priorBerth && !priorBerthHeldByOther)
					occupied.get(priorBerth.stationId)?.delete(priorBerth.berthId);
				let activeVisit = activeVisitFor(actor.key);
				const projectActor = () =>
					projectSystemTrafficAuthority({
						haulerVoyages: voyagesByActor.get(actor.key),
						record: this.world.system.record,
						actor,
						gameTime: tick / 10,
						playerTimeline: arbitrationTimeline,
						occupiedByStation: occupied,
						cruiseCache: this.trafficCruiseCache,
						lanePointArrivalCache: this.trafficLanePointArrivalCache,
						berthCache: this.trafficBerthCache,
						berthCacheTouched: touchedBerthAssignments,
						projectionSystem,
						activeVisit,
					});
				let projection = projectActor();
				const visitFrom = (route: SystemTrafficProjection) =>
					route.visitDepartureAtS !== undefined &&
					route.visitLaunchReadyAtS !== undefined &&
					route.visitAwayOrdinal !== undefined
						? {
								departureAtS: route.visitDepartureAtS,
								launchReadyAtS: route.visitLaunchReadyAtS,
								awayOrdinal: route.visitAwayOrdinal,
								homeBerthId: route.visitHomeBerthId,
								outboundDepartureAtS: route.visitOutboundDepartureAtS,
								outboundArrivalAtS: route.visitOutboundArrivalAtS,
								returnDepartureAtS: route.visitReturnDepartureAtS,
								returnArrivalAtS: route.visitReturnArrivalAtS,
							}
						: undefined;
				// A schedule boundary is intent, not elapsed physical travel. A visit
				// first leaving a parked pose starts now; it may not replay a departure
				// that happened only on paper while another visit was still finishing.
				if (
					priorRoute?.phase === "parked-home" &&
					projection.phase !== "parked-home" &&
					projection.phase !== "launch-queued" &&
					(projection.departureStartedAtS ?? -Infinity) < tick / 10 - 0.05
				) {
					const nextVisit = visitFrom(projection);
					if (nextVisit) {
						activeVisit = {
							...nextVisit,
							homeBerthId: priorRoute.berthId ?? nextVisit.homeBerthId,
							launchReadyAtS: tick / 10,
							outboundDepartureAtS: undefined,
							outboundArrivalAtS: undefined,
							returnDepartureAtS: undefined,
							returnArrivalAtS: undefined,
						};
						projection = projectActor();
					}
				}
				// Queue promotion likewise starts an arrival at this authority tick.
				// Replaying its old ready time here skipped the visible tunnel in one
				// frame when a berth or lane finally became available.
				if (
					(priorRoute?.phase === "clearance-queued" ||
						priorRoute?.phase === "lane-queued") &&
					projection.phase !== "clearance-queued" &&
					projection.phase !== "lane-queued"
				) {
					const continuing = activeVisit ?? visitFrom(projection);
					if (continuing) {
						const returning =
							priorRoute.destinationStationId === actor.homeStationId;
						activeVisit = {
							...continuing,
							...(returning
								? { returnArrivalAtS: tick / 10 }
								: { outboundArrivalAtS: tick / 10 }),
						};
						projection = projectActor();
					}
				}
				/**
				 * **A settled Carrier keeps the berth it is settled in.**
				 *
				 * Once the prior route reads `parked-home`, `activeVisitFor` stops
				 * remembering the finished visit — correctly, it is over — and the
				 * projector replays it from the schedule instead. The replay's
				 * `launchReadyAtS` lands a tick earlier than the remembered one, and
				 * `readyAtS` is part of the berth-assignment cache key, so the next
				 * authority tick misses the cache and re-promotes a ship that has not
				 * moved. A promotion is free to answer with a different berth, and a
				 * parked ship then changes berths without moving.
				 *
				 * Measured at seed 54: `232:station-trade/traffic-03` parked in
				 * `deck-deep` at 1088.0 s under key `…|parked-home|774.1762186` and
				 * was re-promoted to `port-near` at 1088.1 s under
				 * `…|parked-home|774.0762186` — the same visit, the key 0.1 s apart.
				 *
				 * **This is older than the visitor berth and was masked by slack.**
				 * With one carrier per berth the re-promotion had a single candidate
				 * and returned the berth the ship was already in; #279 freed a berth
				 * and the allocator started answering differently. So the pin is here
				 * rather than on the cache key: a key that tolerated the wobble would
				 * hide the re-promotion instead of preventing it.
				 */
				if (
					priorRoute?.berthId &&
					projection.berthId &&
					projection.berthId !== priorRoute.berthId &&
					SETTLED_PHASES.includes(priorRoute.phase) &&
					SETTLED_PHASES.includes(projection.phase) &&
					priorRoute.terminalStationId === projection.terminalStationId
				) {
					// Written into the cache the projector already consults, and not
					// through `activeVisit`: a parked projection replays the finished
					// visit and takes its home berth from *that* replay
					// (`homeBerthId: previous?.berthId` in `station-route.ts`), which
					// overrides anything the caller supplies. The cache is the one
					// channel the promotion reads before it allocates.
					//
					// The keys are the ones this projection just touched, so the
					// rewrite lands on the decision that produced the move rather than
					// on a stale one. If the prior berth turns out to be held by
					// someone else, the collision pass below deletes the entry and
					// re-promotes — which is the same guard a genuine grant gets.
					// **Matched on the key's fields, not on a substring.** A berth id is
					// station-local — every station has a `deck-deep` — so a rewrite
					// keyed on the actor and the berth alone could land on this
					// actor's assignment at a *different* station that happens to name
					// the same berth. `station-route.ts` builds the key as
					// `record | actor | origin | destination | awayOrdinal | phase |
					// readyAtS`, and an actor key carries no `|`, so splitting is
					// exact.
					for (const key of touchedBerthAssignments) {
						const [, keyActor, , keyDestination] = key.split("|");
						if (
							keyActor === actor.key &&
							keyDestination === projection.terminalStationId &&
							this.trafficBerthCache.get(key) === projection.berthId
						)
							this.trafficBerthCache.set(key, priorRoute.berthId);
					}
					projection = projectActor();
				}
				const stationIdFor = (route: SystemTrafficProjection) =>
					route.terminalStationId ??
					(route.phase === "parked-home"
						? actor.homeStationId
						: route.destinationStationId);
				let stationId = stationIdFor(projection);
				// A cached historical grant is normally what prevents a Carrier from
				// swapping pods when current occupancy is replayed. If that grant now
				// collides with an older committed Carrier or the player's reservation,
				// however, it cannot remain authoritative: keeping it would draw two
				// ships on one pad and later make the lower-priority one disappear.
				if (
					projection.berthId &&
					stationId &&
					occupied.get(stationId)?.has(projection.berthId)
				) {
					for (const [key, berthId] of this.trafficBerthCache)
						if (
							berthId === projection.berthId &&
							key.includes(`|${actor.key}|`)
						)
							this.trafficBerthCache.delete(key);
					projection = projectActor();
					stationId = stationIdFor(projection);
				}
				this.trafficRoutes.push(projection);
				if (
					projection.terminalStationId &&
					(projection.phase === "departing" || projection.phase === "arriving")
				) {
					const event = this.recordCarrierTrafficLane(
						projection,
						tick / 10 + 0.1,
					);
					if (event && !arbitrationTimeline.includes(event))
						arbitrationTimeline.push(event);
				}
				if (projection.berthId) {
					if (stationId) {
						const set = occupied.get(stationId) ?? new Set<string>();
						set.add(projection.berthId);
						occupied.set(stationId, set);
					}
				}
			}
			for (const key of this.trafficBerthCache.keys())
				if (!touchedBerthAssignments.has(key))
					this.trafficBerthCache.delete(key);
			this.berthOccupancy.clear();
			for (const [stationId, berths] of occupied)
				this.berthOccupancy.set(stationId, berths);
		}
	}

	/** Convert a projected nose/up pair to the quaternion the ship mesh uses. */
	private trafficQuaternion(
		projection: Pick<TrafficProjection, "nose" | "up">,
		out: THREE.Quaternion,
	): boolean {
		if (!projection.nose) return false;
		this.trafficNose
			.set(projection.nose.x, projection.nose.y, projection.nose.z)
			.normalize();
		if (!projection.up) {
			out.setFromUnitVectors(this.trafficForward, this.trafficNose);
			return true;
		}
		this.trafficUp
			.set(projection.up.x, projection.up.y, projection.up.z)
			.normalize();
		this.trafficAttitude.lookAt(
			this.trafficOrigin,
			this.trafficNose,
			this.trafficUp,
		);
		out.setFromRotationMatrix(this.trafficAttitude);
		return true;
	}

	/** Synchronize contacts and meshes from authority without changing it. */
	private updateTrafficPresentation(cameraPos: Vec3) {
		this.trafficExactParked.clear();
		for (const projection of this.trafficRoutes) {
			const actor = this.trafficActorByKey(projection.key);
			if (!actor) continue;
			// Flown, not projected, while engaged; and a carrier that is not in the
			// world any more — destroyed, or a replacement still being built — is
			// not drawn from its stale route. **A diverted one is**, and from its
			// berth: `parked-home` is a place to be, not an absence.
			if (
				this.trafficEngagements.has(actor.key) ||
				!this.trafficShown(actor.key)
			)
				continue;
			const previous = this.trafficContacts.get(actor.key);
			const settled =
				projection.phase === "parked-home" ||
				projection.phase === "docked-away" ||
				projection.phase === "launch-queued";
			let presented: TrafficProjection = projection;
			if (settled && projection.terminalStationId && projection.berthId) {
				presented = parkedTrafficProjection(
					this.world.system,
					projection.terminalStationId,
					projection.berthId,
					actor,
					this.world.gameTime,
					this.interiorOf(projection.terminalStationId),
				);
				this.trafficExactParked.set(actor.key, presented);
			}
			const prior = settled
				? null
				: this.trafficPreviousRoutes.get(projection.key);
			// Interpolate the *correction*, not two stale absolute positions: one
			// law, `presentedTrafficPos`, which the collision step reads too
			// (`Game.fleetOf`), so the box is swept where the hull is drawn —
			// and turned as it is drawn, by `presentedTrafficAttitude` below.
			const sampledPos = presentedTrafficPos(
				{
					current: presented,
					currentAtS: this.trafficProjectionAtS,
					prior: prior ?? null,
					priorAtS: this.trafficPreviousProjectionAtS,
					settled,
				},
				this.world.gameTime,
			);
			const dx = sampledPos.x - this.world.ship.pos.x;
			const dy = sampledPos.y - this.world.ship.pos.y;
			const dz = sampledPos.z - this.world.ship.pos.z;
			const rangeKm = previous
				? TRAFFIC_DEMATERIALIZE_KM
				: TRAFFIC_MATERIALIZE_KM;
			const visible =
				projection.present !== false &&
				projection.phase !== "abstract-away" &&
				projection.phase !== "hyperspace-away" &&
				dx * dx + dy * dy + dz * dz <= rangeKm * rangeKm;
			if (!visible) {
				if (previous) {
					this.unregisterContact(previous);
					this.trafficContacts.delete(actor.key);
					this.leg.selectableCache = null;
				}
				this.trafficMeshes.get(actor.key)?.removeFromParent();
				continue;
			}
			if (previous) {
				previous.pos.x = sampledPos.x;
				previous.pos.y = sampledPos.y;
				previous.pos.z = sampledPos.z;
				previous.velocity.x = projection.vel.x;
				previous.velocity.y = projection.vel.y;
				previous.velocity.z = projection.vel.z;
			} else {
				const shown = materializeTrafficContact(
					actor,
					{ ...projection, pos: sampledPos },
					this.world.ship.pos,
				);
				if (!shown) continue;
				this.trafficContacts.set(actor.key, shown);
				this.registerContact(shown);
				this.leg.selectableCache = null;
			}
			// The contact's standing is **what the pilot has recorded**, re-derived
			// from the knowledge row's own clock, not the rotation running now: a
			// carrier the pilot has never scanned reads UNKNOWN however the galaxy
			// happens to feel about it today (F8, §6).
			const contact = previous ?? this.trafficContacts.get(actor.key);
			if (contact) contact.standing = this.recordedStanding(actor);
			let mesh = this.trafficMeshes.get(actor.key);
			if (!mesh) {
				mesh = buildShipMesh(actor.hullId, actor.variant).root;
				mesh.name = `traffic-${actor.localCarrierId}`;
				this.trafficMeshes.set(actor.key, mesh);
				this.nearScene.add(mesh);
			} else if (!mesh.parent) this.nearScene.add(mesh);
		}

		for (const projection of this.trafficRoutes) {
			if (this.trafficEngagements.has(projection.key)) continue;
			const contact = this.trafficContacts.get(projection.key);
			const mesh = this.trafficMeshes.get(projection.key);
			if (!contact || !mesh || !mesh.parent) continue;
			mesh.position.set(
				contact.pos.x - cameraPos.x,
				contact.pos.y - cameraPos.y,
				contact.pos.z - cameraPos.z,
			);
			const exact = this.trafficExactParked.get(projection.key);
			const prior = exact
				? null
				: this.trafficPreviousRoutes.get(projection.key);
			// Turned by the law the collision step sweeps it at
			// (`presentedTrafficAttitude`), so the box is where the hull is.
			const attitude = presentedTrafficAttitude(
				{
					current: exact ?? projection,
					currentAtS: this.trafficProjectionAtS,
					prior: prior ?? null,
					priorAtS: this.trafficPreviousProjectionAtS,
				},
				this.world.gameTime,
			);
			if (attitude) this.trafficQuaternion(attitude, mesh.quaternion);
		}

		// Engaged carriers are drawn from their flight (civilian-combat H3).
		for (const [key, engagement] of this.trafficEngagements) {
			const contact = this.trafficContacts.get(key);
			const mesh = this.trafficMeshes.get(key);
			if (!contact || !mesh) continue;
			const { ship, nose, up } = engagement.flight;
			contact.pos.x = ship.pos.x;
			contact.pos.y = ship.pos.y;
			contact.pos.z = ship.pos.z;
			contact.velocity.x = ship.vel.x;
			contact.velocity.y = ship.vel.y;
			contact.velocity.z = ship.vel.z;
			if (!mesh.parent) this.nearScene.add(mesh);
			mesh.position.set(
				ship.pos.x - cameraPos.x,
				ship.pos.y - cameraPos.y,
				ship.pos.z - cameraPos.z,
			);
			if (this.trafficQuaternion({ nose, up }, this.trafficToQuaternion))
				mesh.quaternion.copy(this.trafficToQuaternion);
		}
	}

	/**
	 * One frame of a Traffic carrier's ring, at either end of its jump.
	 *
	 * The age is **signed** (#1006): a ring runs from `CROSSING.openS` before its
	 * crossing to `CROSSING.windowEndS` after it, so a watcher sees it tear open
	 * with nothing in it, flare as the hull passes through, and seal behind it.
	 * The old window was `[0, riftEndS)` — the ring could only appear once the
	 * ship was already sitting inside it, which is the frame the principal saw.
	 * The ring is drawn from `route.jump` alone, so an arrival whose hauler is
	 * still in another system (`present: false`) gets its opening on screen.
	 * The listener is the camera: its right axis, not the hull's, pans a ring.
	 */
	private updateTrafficRifts(
		cameraPos: Vec3,
		cameraRotation: THREE.Quaternion,
	) {
		for (const [id, expiresAtS] of this.trafficJumpSounds)
			if (this.world.gameTime >= expiresAtS) this.trafficJumpSounds.delete(id);
		const shown = new Set<string>();
		for (const route of this.trafficRoutes) {
			const jump = route.jump;
			const actor = this.trafficActorByKey(route.key);
			if (!jump || !actor || !this.trafficShown(route.key)) continue;
			const age = this.world.gameTime - jump.atS;
			const id = route.key + "|" + jump.kind + "|" + jump.atS;
			const range = this.trafficRifts.has(id)
				? TRAFFIC_DEMATERIALIZE_KM
				: TRAFFIC_MATERIALIZE_KM;
			if (
				!npcRiftVisible(age) ||
				length(sub(jump.pos, this.world.ship.pos)) > range
			)
				continue;
			shown.add(id);
			let rift = this.trafficRifts.get(id);
			if (!rift) {
				rift = new ArrivalRift({
					pos: jump.pos,
					nose: jump.kind === "departure" ? scale(jump.nose, -1) : jump.nose,
					reachKm: HULL_REACH_KM[actor.hullId],
				});
				rift.object.name = "traffic-" + jump.kind + "-rift";
				this.trafficRifts.set(id, rift);
				this.nearScene.add(rift.object);
			}
			const { strength, flare } = npcRiftLook(age);
			rift.update(strength, age, cameraPos, flare);
			if (!this.trafficJumpSounds.has(id)) {
				// The sound arrives with the *opening*, not with the ship: the ring's
				// own length is the crossing's window, and it starts `openS` before
				// the hull is here at all.
				this.trafficJumpSounds.set(id, jump.atS + CROSSING_TIMELINE.windowEndS);
				const rel = sub(jump.pos, cameraPos),
					distance = length(rel);
				const r = new THREE.Vector3(1, 0, 0).applyQuaternion(cameraRotation);
				const right = { x: r.x, y: r.y, z: r.z };
				const spatial = {
					pan:
						distance > 0
							? Math.max(-1, Math.min(1, dot(rel, right) / distance))
							: 0,
					gain: 1 / (1 + distance),
				};
				this.play({
					kind: "witchspaceUnfold",
					seconds: WITCHSPACE.exitS - WITCHSPACE.unfoldAtS,
					spatial,
				});
				this.play({
					kind: "witchspaceRift",
					seconds: CROSSING_TIMELINE.windowS,
					spatial,
				});
			}
		}
		for (const [id, rift] of this.trafficRifts)
			if (!shown.has(id)) {
				rift.object.removeFromParent();
				disposeSubtree(rift.object);
				this.trafficRifts.delete(id);
			}
	}
	/** The Traffic actors flying their projection now: the operational ones. */
	private flyingTraffic(): TrafficActor[] {
		return flyingTrafficActors(this.trafficCandidates(), (key) =>
			this.carrierCondition(key),
		);
	}

	/**
	 * The diverted carriers, drawn standing in their home berths (H3b).
	 *
	 * Not `projectSystemTrafficAuthority`: a struck carrier is not arbitrating
	 * for a lane, has no visit to hold, and its schedule's current term is the
	 * leg it was pulled off mid-way. The one projection that answers "where does
	 * this carrier stand in its own berth" is the parked one — the same
	 * projection a carrier before its first departure is drawn with, which is
	 * what makes the divert need no new form of its own.
	 */
	private divertedTraffic(): TrafficActor[] {
		return parkedHomeTrafficActors(this.trafficActors, (key) =>
			this.carrierCondition(key),
		);
	}

	private divertedProjections(
		gameTime: number,
		projectionSystem: System,
	): SystemTrafficProjection[] {
		return this.divertedTraffic().map((actor) =>
			projectParkedTrafficActor({ actor, gameTime, projectionSystem }),
		);
	}

	private trafficOperational(key: CarrierKey): boolean {
		return fliesItsRoute(this.carrierCondition(key));
	}

	/** Drawn at all? A diverted carrier is, in its berth; a destroyed one and a
	 *  replacement under construction are not. */
	private trafficShown(key: CarrierKey): boolean {
		return trafficPresence(this.carrierCondition(key)) !== "absent";
	}

	/**
	 * One frame of civilian combat (`civilian-control.md` H2, H3, H10).
	 *
	 * **A shot that lands on a projected carrier engages it**: the carrier is
	 * handed from its projection to flight at the pose it is drawn in, and the
	 * same step then lands the shot. An engaged carrier is stepped through the
	 * shared condition model on its own hull; an armed one's return fire goes
	 * through `takeDamage` like the raider's. **A survivor is diverted** (H3b,
	 * H3c): the frame that spends hull points writes its `disable` and its
	 * repair, and the pilot keeps flying the ship that runs — until it is out of
	 * the band, where it stops being flown and starts being a carrier parked at
	 * home (`parkedHomeTrafficActors`).
	 */
	private stepTrafficEngagements(
		dt: number,
		shot: PlayerShot,
		solids: readonly AvoidSphere[],
	) {
		const pilot: DuelPilot = {
			ship: this.world.ship,
			nose: this.nose(),
			aimOrigin: this.weaponOrigin(),
			aimNose: this.beamAim(),
			hull: this.condition.hull,
			frame: this.localFrameMotion(dt),
			solids,
		};
		if (shot.fired && shot.damage > 0) this.engageStruckTraffic(pilot);
		this.stepEngagedTraffic(pilot, shot, dt);
	}

	/** Hand every projected carrier the beam lands on to flight at the pose it
	 *  is drawn in; the same frame's step then lands the shot. */
	private engageStruckTraffic(pilot: DuelPilot) {
		for (const [key, contact] of this.trafficContacts) {
			if (this.trafficEngagements.has(key)) continue;
			const actor = this.trafficActorByKey(key);
			if (!actor) continue;
			if (
				!trafficInSights(
					pilot.aimOrigin,
					pilot.aimNose,
					contact.pos,
					actor.hullId,
				)
			)
				continue;
			const route = this.trafficRouteByKey(key);
			// Its drawn attitude, or failing that the way it is moving.
			const nose =
				route?.nose ??
				normalizeOr(sub(contact.velocity, pilot.frame.start), v3(0, 0, -1));
			this.trafficEngagements.set(
				key,
				engage(
					{
						key,
						hullId: actor.hullId,
						pos: contact.pos,
						vel: contact.velocity,
						nose,
						up: route?.up ?? null,
						voyageOrdinal: this.trafficVoyage(actor),
						loadout: this.npcFitFor(actor.hullId, actor.key),
					},
					carrierInstanceSeed(
						this.trafficHomeRecord({ key }).seed,
						key,
						this.carrierCondition(key).instanceOrdinal,
						DOMAIN.TRAFFIC_ENGAGEMENT,
					),
					// The clock starts where the **world** left it, not at zero: a
					// fight resumed after a reload is the same incident, and a fresh
					// engagement would otherwise be a fresh five seconds. The pilot's
					// own fire put it here, so an armed hull closes on them.
					{
						assaultAlreadyCharged: assaultCharged(this.legalStatus(), key),
						byPilot: true,
					},
				),
			);
		}
	}

	/** Step the engaged carriers: return fire, a kill, a divert, or out of range
	 *  back to the projection. */
	private stepEngagedTraffic(pilot: DuelPilot, shot: PlayerShot, dt: number) {
		for (const [key, engagement] of this.trafficEngagements) {
			const actor = this.trafficActorByKey(key);
			if (!actor) {
				this.trafficEngagements.delete(key);
				continue;
			}
			const step = stepEngagement(engagement, pilot, shot, dt);
			if (step.returnFire)
				this.takeDamage(
					step.returnFire.amount,
					step.returnFire.side,
					`fired on by ${actor.callsign}`,
					{ kind: "gunfire", name: actor.callsign },
				);
			// **The hail first, and before anything is written.** The victim
			// transmits on the frame the first hit lands, and it does so whether
			// or not the frame also ends the fight — a carrier that dies inside
			// five seconds of fire still said it, and #396's legibility rule is
			// about the pilot being told, not about the charge landing.
			if (step.firstHit) this.hailTrafficCarrier(actor);
			if (step.assaultCrossed)
				this.assaultTrafficCarrier(actor, step.engagement);
			if (step.destroyed) {
				this.destroyTrafficCarrier(actor, step.engagement);
				continue;
			}
			// The strike is written the frame the hull gives way, and the fight
			// carries on: H3's intent does not stop because the world has decided
			// where this ship sleeps tonight.
			if (step.hullStruck) this.divertTrafficCarrier(actor, step.engagement);
			const rangeKm = length(
				sub(step.engagement.flight.ship.pos, this.world.ship.pos),
			);
			if (rangeKm > TRAFFIC_DEMATERIALIZE_KM) {
				this.trafficEngagements.delete(key);
				// A survivor the pilot merely outran goes back to the projection it
				// was struck in, and keeps its contact: the next frame draws it at
				// the pose it would have had. **A diverted one has nowhere to go
				// back to** — its projection is a berth, and the berth is not where
				// the pilot is standing. Leaving the contact alive would snap the
				// ship from the sky onto its berth the frame the fight ends.
				if (!this.trafficOperational(key)) this.forgetTrafficContact(key);
				continue;
			}
			this.trafficEngagements.set(key, step.engagement);
		}
	}

	private trafficActorByKey(key: CarrierKey): TrafficActor | undefined {
		this.trafficCandidates();
		return this.trafficByKey.get(key);
	}

	/** Take one carrier out of what the player can look at: the scanner's list,
	 *  the selectable set. Not the lock — a diverted carrier is still out there
	 *  with a lock worth keeping, and only the kill drops that with the ship. */
	private forgetTrafficContact(key: CarrierKey): void {
		const contact = this.trafficContacts.get(key);
		if (!contact) return;
		this.unregisterContact(contact);
		this.trafficContacts.delete(key);
		this.leg.selectableCache = null;
	}

	private trafficRouteByKey(key: CarrierKey) {
		return this.trafficRoutes.find((r) => r.key === key);
	}

	/** The voyage a carrier flies now: its engagement's, fixed when the fight
	 *  began, or else its route's (`flownVoyageOrdinal`). */
	private trafficVoyage(actor: TrafficActor): number {
		return (
			this.trafficEngagements.get(actor.key)?.voyageOrdinal ??
			flownVoyageOrdinal(
				this.trafficRouteByKey(actor.key),
				trafficScheduleAt(actor, this.world.gameTime).awayOrdinal,
			)
		);
	}

	/** One carrier's manifest for one voyage — the one expression the kill drops
	 *  and a probe reads, so the two cannot drift apart (sage #368). */
	private trafficManifest(
		actor: TrafficActor,
		instanceOrdinal: number,
		voyageOrdinal: number,
	) {
		const record = this.trafficHomeRecord(actor);
		return carrierManifest(
			record.seed,
			actor.key,
			instanceOrdinal,
			voyageOrdinal,
			{
				// A scan and a kill read the same fitted hold.
				holdT: fittedCapacity(
					actor.hullId,
					this.npcFitFor(actor.hullId, actor.key, instanceOrdinal),
				).holdT,
				government: record.government,
			},
		);
	}

	/** Every berth in this system as the earshot question wants it. Stations
	 *  only: a planet and the star do not answer a distress call. */
	private earshotStations(): EarshotStation[] {
		return this.world.system.bodies
			.filter((body) => body.kind === "station")
			.map((body) => {
				const station = stationOf(this.world.system, body.id);
				return {
					key: this.stationKey(station),
					pos: body.pos,
					type: station.type,
				};
			});
	}

	/**
	 * The raw facts of one offence against one carrier, for `legal.ts`'s
	 * `chargeOffence` (H4, H5, H9, #396's amendment of H5's reach, #633's D2).
	 * The law is the event's; this only says what happened.
	 *
	 * `before` is the carrier's row as it stood **before** the act applied its
	 * transition. That ordering is the rule, not a preference: the divert books
	 * its own repair in the same tick as the disable, so a row read afterwards
	 * already describes a struck carrier and the strike would credit itself its
	 * own charge — and a kill's row afterwards is the replacement, the next
	 * instance, whose standing is a different draw. Both the instance and the
	 * strike's clock (`strikeClock`) are read off that one row.
	 *
	 * `victim` is where the **carrier** stood, and the earshot is measured from
	 * it and not from the player. That is the whole of #396's amendment to H5:
	 * the transmission is the victim's, so a berth 5 000 km from the pilot and
	 * 80 000 km from the carrier being shot at hears nothing (`DISTRESS_RANGE_KM`
	 * is the reach, not the pilot's neighbourhood), and one 50 000 km from the
	 * victim is filed even though no frame body would have been standing that far
	 * from a ship beside it — where the old rule filed exactly one berth, the one
	 * the *attacker* happened to be parked at.
	 */
	private offenceFacts(
		actor: TrafficActor,
		before: EffectiveCarrier,
		offence: Offence,
		/** Where the victim stood when the act was done. The fight is passed
		 *  rather than a position plucked out of it at each of the three call
		 *  sites, all of which pass the same one. */
		engagement: Engagement,
	): OffenceFacts {
		const record = this.world.system.record;
		return {
			offence,
			galaxy: record.galaxy,
			now: this.world.gameTime,
			systemSeed: this.trafficHomeRecord(actor).seed,
			carrier: {
				key: actor.key,
				instanceOrdinal: before.instanceOrdinal,
				struckAt: strikeClock(before),
			},
			victim: engagement.flight.ship.pos,
			stations: this.earshotStations(),
		};
	}

	/**
	 * The sustained-fire charge (`civilian-control.md` H4's third rung, #396): the
	 * pilot's fire has landed on this ordinary carrier for `ASSAULT_FIRE_S`, and
	 * that is an offence before a single hull point has been spent.
	 *
	 * **This is the frame the flight report was about.** A pilot who held a beam
	 * on a Clean miner reached the divert — and therefore Wanted, and therefore a
	 * closed berth — with nothing said at any point in between. Here the clock
	 * crosses while the shields are still two-thirds up, and the pilot is told:
	 * one sentence on the glass (`charge-notice.ts`, drawn with the scoop's
	 * notice) and one line on the Communications log.
	 *
	 * **The claim this comment used to make was false, and #447 corrected it
	 * where it was made.** It said the rail named the transmitter and `lastExit`
	 * said what it cost, "the same form the divert and the kill already use".
	 * The rail's value is the **first hit's** hail, written ~4.9 s earlier by
	 * `hailTrafficCarrier`, and `hailRailValue` returns a bare callsign rather
	 * than a verdict; `lastExit` goes only to `#hud`, which the page clips to
	 * `1 px x 1 px`. So the form the divert and the kill "already use" reached no
	 * pilot either. `lastExit` keeps its line here as probe evidence that a
	 * string was authored, and it is not the voice.
	 *
	 * **A charge that cost nothing is not recorded.** The target's true standing
	 * can make the five seconds lawful (F7), and a lawful act has no mark to
	 * leave: the fight's own latch still lands, so the clock cannot cross twice
	 * inside it, but the world keeps no record that would later discount a strike
	 * the pilot was never billed 13 for.
	 */
	private assaultTrafficCarrier(actor: TrafficActor, engagement: Engagement) {
		const now = this.world.gameTime;
		const carrier = this.carrierCondition(actor.key);
		// **One event, one write** (#633): the heat, the hearers and the mark
		// that this carrier's assault is paid. The mark is written only when the
		// charge cost anything — a mark for a lawful five seconds would discount
		// a later strike against a carrier whose rotation has since turned it
		// Clean — and the law owns that rule, not this site. Saved only when it
		// wrote (#631).
		const charge = chargeOffence(
			this.commerceWorld,
			this.offenceFacts(actor, carrier, "assault", engagement),
		);
		this.adoptWorld(charge.world);
		const { heat } = charge;
		const event = { callsign: actor.callsign };
		this.leg.lastExit = chargeExit(event, heat > 0);
		// **And the pilot is told, which is the whole of #457.** Only a charge
		// that cost something: a lawful five seconds (F7) leaves no mark on the
		// world and is not a thing the pilot was booked for, so saying so on the
		// glass would be the console accusing them of something the law did not.
		if (heat > 0) {
			// Sounded with the notice, not with the charge: a second charge
			// inside the first's reading time keeps the first on the glass
			// (`nextChargeNotice`), and a tone with nothing new to read is noise.
			const notice = nextChargeNotice(this.leg.charged, event);
			if (notice !== this.leg.charged) this.consoleNotify("bad");
			this.leg.charged = notice;
			this.charges.push({
				at: now,
				key: actor.key,
				text: chargeLogText(event),
			});
			// Bounded like the hails, and for the same reason: a screenful is what
			// the log can show, and a held trigger may not grow this past one.
			if (this.charges.length > CHARGE_LOG_KEEP) this.charges.shift();
		}
	}

	/**
	 * A struck Clean carrier's transmission (#396 §3): the victim telling the
	 * pilot to stop, on the frame the first hit lands.
	 *
	 * **Session-only, and that is the ruling rather than an omission.** #396
	 * offered a saved fact and a canister-like loss on reload, and chose the
	 * loss: a hail is an event that happened to *this* session's pilot, and the
	 * 30-minute decay makes forgetting one a small loss. `raider-log.ts` derives
	 * its lines from world state and keeps no store, and this line is the
	 * exception — the module's header says why.
	 *
	 * **Clean only, by F7's judgement and not the pilot's knowledge.** A Wanted
	 * carrier being shot at is an outlaw being stopped, and it does not get to
	 * report a crime the pilot is entitled to commit; hailing then would make the
	 * rail's first value a lie about who is the victim.
	 */
	private hailTrafficCarrier(actor: TrafficActor) {
		const record = this.world.system.record;
		const carrier = this.carrierCondition(actor.key);
		if (
			carrierStanding(
				this.trafficHomeRecord(actor).seed,
				actor.key,
				carrier.instanceOrdinal,
				this.world.gameTime,
			) !== "clean"
		)
			return;
		const guarded = this.hailed.get(record.galaxy) ?? new Set<CarrierKey>();
		if (guarded.has(actor.key)) return;
		guarded.add(actor.key);
		this.hailed.set(record.galaxy, guarded);
		this.hails.push({
			line: {
				at: this.world.gameTime,
				key: actor.key,
				text: hailText(actor.callsign),
			},
			callsign: actor.callsign,
		});
		// Bounded by the log's own length: a long session with a trigger held
		// cannot grow this past a screenful of hails.
		//
		// **Flat, where the guard above is bucketed by galaxy, and the two are
		// different questions.** The guard asks "has this carrier already been
		// heard from", and a `CarrierKey` only means something inside a galaxy, so
		// its scope has to be one. This asks "what has the pilot been told this
		// session, most recent last" — a history the Communications log draws as
		// one list, and the bound that keeps it a screenful is the count itself.
		// Bucketing it would keep a screenful *per galaxy* and make the rail's
		// history a different length depending on how many systems were flown.
		if (this.hails.length > HAIL_LOG_KEEP) this.hails.shift();
		// A message, which played `alert` before #546 and still does on
		// `?consolesound=legacy`.
		this.consoleNotify("message", "hail");
		// The struck carrier, on the radio (#600).
		this.sayComms("ceaseFire", actor.key);
	}

	/**
	 * What the Signals rail's `HAILS` label carries: a carrier transmitting
	 * **now**, or `NONE`.
	 *
	 * **`NONE` and not blank.** A label that shows nothing when nothing has
	 * happened is a label a pilot cannot distinguish from a console that has not
	 * been wired up — which is exactly what this one was for three hundred lines
	 * of its life, and the reason #396 asked for a value rather than for a
	 * brighter alarm.
	 *
	 * **And `NONE` again as soon as nobody is being shot at.** A carrier is
	 * transmitting while the pilot is still shooting it, which is what
	 * `trafficEngagements` already knows — the fight's own record, ended by a
	 * break-off, a kill or a reload. The first draft of this read the last hail
	 * in the store and so showed the speaker forever after: a rail is a present-
	 * tense instrument, and one that can only ever add is a log with a shorter
	 * memory, which the log underneath it already is and does better.
	 */
	private hailRailValue(): string {
		for (let i = this.hails.length - 1; i >= 0; i--) {
			const hail = this.hails[i];
			if (this.trafficEngagements.has(hail.line.key)) return hail.callsign;
		}
		return "NONE";
	}

	/**
	 * A hull strike (`civilian-control.md` H3b, H3c, H3d): the carrier is disabled
	 * by the player's own fire and booked into its home berth in the same tick,
	 * and the strike is an offence.
	 *
	 * **Gated on `operational`, and the gate is load-bearing.** `disable` is
	 * legal from an `operational` carrier only — `world-state.ts` throws rather
	 * than no-oping — and a fight lasts dozens of frames after the hull gives
	 * way. The gate reads the world rather than a flag on the engagement,
	 * because the divert outlives the session that caused it: reload into a
	 * fight with a carrier already heading home and no engagement remembers
	 * having struck it.
	 *
	 * **Nothing here ends the fight.** The ship that survives keeps fleeing on
	 * its own hull (H3), and the pilot keeps the lock: what changes is where the
	 * world says it will be afterwards.
	 */
	private divertTrafficCarrier(actor: TrafficActor, engagement: Engagement) {
		const now = this.world.gameTime;
		const carrier = this.carrierCondition(actor.key);
		if (carrier.condition !== "operational") return;
		for (const event of trafficDiversion(
			systemIndexOfKey(actor.key),
			actor,
			now,
		))
			this.applyCarrierTransition(actor.key, event, actor.hullId);
		// Charged against the row read before the transition above (#633).
		const charge = chargeOffence(
			this.commerceWorld,
			this.offenceFacts(actor, carrier, "struck", engagement),
		);
		this.adoptWorld(charge.world);
		const { heat } = charge;
		this.leg.lastExit =
			heat > 0
				? `${actor.callsign} disabled — running home, and that is an offence`
				: `${actor.callsign} disabled — running home`;
	}

	/**
	 * A kill (`civilian-control.md` H1, H4, H9, H11): the carrier's destroy with
	 * its scheduled replacement, the manifest a scan would have shown dropped as
	 * canisters, and the offence judged on its true standing and written.
	 */
	private destroyTrafficCarrier(actor: TrafficActor, engagement: Engagement) {
		const now = this.world.gameTime;
		// Read once, before anything is written: the instance that is about to
		// die, the condition the kill has to be legal from, and — if the pilot
		// finished off a carrier they had already struck — the offence this
		// episode has already cost them (H9).
		const carrier = this.carrierCondition(actor.key);
		const manifest = this.trafficManifest(
			actor,
			carrier.instanceOrdinal,
			engagement.voyageOrdinal,
		);
		for (const event of trafficKillTransitions(
			systemIndexOfKey(actor.key),
			actor,
			carrier.condition,
			now,
		))
			this.applyCarrierTransition(actor.key, event, actor.hullId);
		this.scrapTrafficCarrier(actor, engagement, manifest);
		// Charged against the row read before the transition above (#633).
		const charge = chargeOffence(
			this.commerceWorld,
			this.offenceFacts(actor, carrier, "destroyed", engagement),
		);
		this.adoptWorld(charge.world);
		const { heat } = charge;
		this.leg.lastExit =
			heat > 0
				? `${actor.callsign} destroyed — an offence`
				: `${actor.callsign} destroyed`;
	}

	/**
	 * A kill by impact (`collision.md` §3, §6; node #664): the kill's
	 * transitions, named for the impact rather than the gun, and the wreck a
	 * kill by fire leaves — and **no charge**, because an impact is not yet an
	 * offence (`collision.md` §10; #675 builds that).
	 */
	private impactKillTrafficCarrier(
		actor: TrafficActor,
		engagement: Engagement,
		cause: Provenance,
	) {
		const carrier = this.carrierCondition(actor.key);
		const manifest = this.trafficManifest(
			actor,
			carrier.instanceOrdinal,
			engagement.voyageOrdinal,
		);
		for (const event of trafficKillTransitions(
			systemIndexOfKey(actor.key),
			actor,
			carrier.condition,
			this.world.gameTime,
			cause,
		))
			this.applyCarrierTransition(actor.key, event, actor.hullId);
		this.scrapTrafficCarrier(actor, engagement, manifest);
		this.leg.lastExit = `${actor.callsign} destroyed in a collision`;
	}

	/**
	 * What every kill of an ordinary carrier leaves, whoever made it: the
	 * manifest a scan would have shown dropped as canisters, the explosion, and
	 * the ship, its engagement, its contact and the lock on it gone.
	 */
	private scrapTrafficCarrier(
		actor: TrafficActor,
		engagement: Engagement,
		manifest: ReturnType<Game["trafficManifest"]>,
	) {
		this.leg.canisters = [
			...this.leg.canisters,
			...dropManifestCanisters({
				systemSeed: this.trafficHomeRecord(actor).seed,
				key: actor.key,
				manifest,
				killedAt: this.world.gameTime,
				pos: engagement.flight.ship.pos,
				vel: engagement.flight.ship.vel,
				frameVel: this.localFrame(),
				frameBodyId: this.frameBody?.id ?? null,
			}),
			...dropFittingCanister(
				{
					systemSeed: this.trafficHomeRecord(actor).seed,
					government: this.trafficHomeRecord(actor).government,
					key: actor.key,
					killedAt: this.world.gameTime,
					pos: engagement.flight.ship.pos,
					vel: engagement.flight.ship.vel,
					frameVel: this.localFrame(),
					frameBodyId: this.frameBody?.id ?? null,
				},
				armedNpc(actor.hullId)
					? npcFittingDrop(
							engagement.loadout ?? this.npcFitFor(actor.hullId, actor.key),
							this.npcFitSeedFor(actor.key),
						)
					: undefined,
			),
		];
		this.detonate({
			key: actor.key,
			pos: engagement.flight.ship.pos,
			vel: engagement.flight.ship.vel,
			reachKm: HULL_REACH_KM[actor.hullId],
		});
		this.trafficEngagements.delete(actor.key);
		this.forgetTrafficContact(actor.key);
		// The lock goes with the ship, as the raider's, relay's and canister's
		// do. The replacement comes back under the same key (H1), and a lock left
		// here would hand it back already selected with the gimbal on it
		// (sage #368).
		if (this.targetId === actor.key) this.targetId = null;
		this.trafficMeshes.get(actor.key)?.removeFromParent();
	}

	/**
	 * What a probe reads of ordinary traffic under fire: each materialized
	 * carrier with its condition, true standing and hold now, whether it is
	 * engaged, and the player's legal status. Derived on read, as the game
	 * derives them, so a probe restates none of it.
	 */
	trafficReadout() {
		const now = this.world.gameTime;
		return {
			contacts: [...this.trafficContacts].map(([key, contact]) => {
				const actor = this.trafficActorByKey(key);
				const carrier = this.carrierCondition(key);
				const engagement = this.trafficEngagements.get(key);
				return {
					key,
					callsign: actor?.callsign ?? null,
					hullId: actor?.hullId ?? null,
					pos: { ...contact.pos },
					vel: { ...contact.velocity },
					condition: carrier.condition,
					instanceOrdinal: carrier.instanceOrdinal,
					// Where the row leaves it, as Traffic draws it: on a route, in a
					// berth, or not at all.
					presence: trafficPresence(carrier),
					repairCompletesAt: carrier.recovery?.completesAt ?? null,
					standing: carrierStanding(
						this.trafficHomeRecord({ key }).seed,
						key,
						carrier.instanceOrdinal,
						now,
					),
					manifest: actor
						? this.trafficManifest(
								actor,
								carrier.instanceOrdinal,
								this.trafficVoyage(actor),
							)
						: [],
					engaged: engagement !== undefined,
					phase: engagement?.flight.phase ?? null,
					hull: engagement?.condition.hull ?? null,
					// #396: the sustained-fire clock, read off the engagement
					// rather than restated — a probe checking that the charge
					// arrives at the declared seconds reads the same figure the
					// step compares against.
					landedFireS: engagement?.landedFireS ?? null,
					assaultCharged: engagement?.assaultCharged ?? null,
				};
			}),
			// The hails this session has heard. Session state, so this is the
			// store and not a derivation of it.
			hails: this.hails.map((h) => ({ ...h.line, callsign: h.callsign })),
			legal: {
				...this.legalStatus(),
				// The stored pair is at its stamp; `heatNow` is decayed to the clock,
				// which is what the standing reads. `witnesses` rides along on the
				// spread — H6's list is part of the saved status, so a probe reads
				// the law's memory rather than a copy of it.
				heatNow: heatAt(this.legalStatus(), now),
				standing: this.legalStanding(),
			},
			/**
			 * Every station in this system and the law's answer about its berth
			 * (H5's witness, H7's shipyard standing).
			 *
			 * **Both halves, not just the answer.** `refusedByLaw` is what the
			 * protocol will do; `witnessed` is why. A probe that could only read
			 * the composed one could not tell H5's refusal from H7's, which is the
			 * distinction the whole change is about — a shipyard refusing at Wanted
			 * is not a witness, and a trade station that saw a kill is not a
			 * shipyard.
			 */
			stations: this.world.system.bodies
				.filter((body) => body.kind === "station")
				.map((body) => {
					const station = stationOf(this.world.system, body.id);
					const key = this.stationKey(station);
					return {
						id: body.id,
						key,
						type: station.type,
						// Where the berth is, because #396's reach is a distance from
						// the **victim** and a probe checking it has to measure the
						// same thing the game measured rather than re-derive it from
						// a body list it would have to assemble itself.
						pos: body.pos,
						witnessed: this.legalStatus().witnesses.includes(key),
						refusedByLaw: this.refusedByLaw(body.id),
					};
				}),
			// Every carrier Traffic is holding at a berth rather than on a route,
			// and the clock it rejoins its schedule at — read off the roster rather
			// than the materialized set, because a probe checking that a struck
			// carrier has left its route is standing somewhere else when it asks.
			parkedHome: this.divertedTraffic().map((actor) => ({
				key: actor.key,
				callsign: actor.callsign,
				homeStationId: actor.homeStationId,
				backAtS: this.carrierCondition(actor.key).recovery?.completesAt ?? null,
			})),
			haulers: [...this.trafficHaulers.values()].map((p) => ({
				key: p.actor.key,
				homeIndex: p.homeRecord.index,
				hullId: p.actor.hullId,
				name: this.drawnName(p.actor),
				voyages: this.trafficVoyages(p.actor, this.world.gameTime),
			})),
			rifts: [...this.trafficRifts].map(([id, r]) => ({
				id,
				anchor: r.anchor,
				strength: r.strength,
			})),
			authorityReady: this.trafficAuthorityReady(),
		};
	}

	/** The selected ordinary carrier, or `undefined` for anything else — a
	 *  station, a relay, a canister, a pirate (F10: raiders keep their kill-time
	 *  draw and are not this verb's subject). */
	private scanSubject(target: Body | null): TrafficActor | undefined {
		if (!target || !isDisplayContact(target)) return undefined;
		return this.trafficActorByKey(target.id as CarrierKey);
	}

	private systemSweepContext() {
		return {
			fitted: relayScannerFitted(equipmentNames(this.commander.loadout)),
			flying: this.dock.phase === "flying",
			cruise: this.leg.regime === "cruise" || this.leg.spoolLeftS > 0,
		};
	}

	private startSystemSweep() {
		const context = this.systemSweepContext();
		this.sweepStatus = sweepRefusal(context) ?? "Charging";
		this.sweepCharge = beginSweep(
			this.sweepCharge,
			this.world.gameTime,
			context,
		);
	}

	private abortSystemSweep() {
		this.sweepStatus = this.sweepCharge ? SWEEP_INTERRUPTED : SWEEP_IDLE;
		this.sweepCharge = null;
	}

	private stepFieldDiscovery(previous: FieldDiscoveryMotion) {
		this.adoptWorld(
			discoverNearbyFields(this.commerceWorld, {
				record: this.world.system.record,
				contents: this.world.system.contents,
				shipPos: this.world.ship.pos,
				gameTime: this.world.gameTime,
				previous,
			}),
		);
	}

	private stepSystemSweep() {
		const before = this.sweepCharge;
		if (!before) return;
		const result = stepSweep(
			before,
			this.world.gameTime,
			this.systemSweepContext(),
		);
		this.sweepCharge = result.charge;
		if (!result.completed) {
			if (!result.charge) this.sweepStatus = SWEEP_INTERRUPTED;
			return;
		}
		const { galaxy, index } = this.world.system.record;
		this.advanceShipmentClock();
		const found = sweepSources(
			{ ...this.commerceWorld, gameTime: this.world.gameTime },
			galaxy,
			index,
		);
		this.sweepReadings = replaceSystemReadings(
			this.sweepReadings,
			found,
			galaxy,
			index,
		);
		this.adoptWorld(
			recordBeaconSweep(this.commerceWorld, galaxy, index, this.world.gameTime),
		);
		this.sweepStatus = sweepCompletion(found.length);
		this.saveDirty();
	}

	private sweepPanelCache: {
		key: string;
		readings: SweepReading[];
		panel: SweepPanel;
	} | null = null;
	private systemSweepPanel(): SweepPanel {
		const now = this.world.gameTime;
		const { galaxy, index } = this.world.system.record;
		const context = this.systemSweepContext();
		const remaining = sweepRemainingS(this.sweepCharge, now);
		const key = `${context.fitted}|${context.flying}|${context.cruise}|${galaxy}|${index}|${this.leftTab}|${Math.floor(now)}|${remaining}|${this.sweepStatus}`;
		if (
			this.sweepPanelCache?.key === key &&
			this.sweepPanelCache.readings === this.sweepReadings
		)
			return this.sweepPanelCache.panel;
		const panel = sweepPanel(this.sweepReadings, now, this.commerceWorld.seed, {
			...context,
			galaxyIndex: galaxy,
			systemIndex: index,
			visible: this.leftTab === "Sweep",
			charge: this.sweepCharge,
			status: this.sweepStatus,
		});
		this.sweepPanelCache = { key, readings: this.sweepReadings, panel };
		return panel;
	}

	/**
	 * One frame of the scan (§4).
	 *
	 * The armed Identity Scanner charges while the trigger and sightline are
	 * held. One completed hold writes one reading; keeping the trigger down
	 * afterwards leaves its age intact.
	 */
	private stepScan(dt: number) {
		const target = this.targetBody();
		const actor = this.scanSubject(target);
		const fitted = scanFitted(equipmentNames(this.commander.loadout));
		const { scanRangeKm, scanChargeS } = this.scannerFigures();
		// **A subject, not a boolean.** Five seconds spent with the nose swinging
		// across three carriers is five seconds on none of them, and a charge that
		// does not record whose it is cannot say when to start over — the blocker
		// sage #384 round 1 found, where one long lock could bank a charge on one
		// ship and spend it on another.
		// **The cone is on the sightline, not on the hull.** `nose()` is the
		// ship's rotation and `weaponAim()` is the camera's, and `main.ts`'s own
		// note beside `forwardOf` says they "differ whenever the pilot looks off
		// the nose". The guns already settled which one "where I am pointing"
		// means in this game: they fire along `weaponAim()`. Measuring the scan
		// from the hull meant a pilot had to put a carrier far down the cockpit
		// screen — off the reticle, onto the hull — to start a scan they could see
		// they were aimed at. Found by flying it, not by any test of mine: every
		// row and probe places the nose and the sight on one ray, which makes them
		// the same vector by construction and cannot see this at all.
		const aim = this.weaponAim();
		const held: ScanSubject | null =
			actor !== undefined &&
			fitted &&
			target !== null &&
			scanInRange(length(sub(target.pos, this.world.ship.pos)), scanRangeKm) &&
			scanConeHeld(aim, normalizeOr(sub(target.pos, this.world.ship.pos), aim))
				? { key: actor.key }
				: null;
		const before = this.leg.scanHold;
		this.leg.scanHold = stepScanHold(
			before,
			held,
			dt,
			this.scanTrigger(),
			scanChargeS,
		);
		if (!actor || !scanCompleted(before, this.leg.scanHold, scanChargeS))
			return;
		const { instanceOrdinal } = this.carrierCondition(actor.key);
		this.commerceWorld = observeScan(
			this.commerceWorld,
			this.world.system.record.galaxy,
			actor.key,
			this.world.gameTime,
			{ instanceOrdinal, voyageOrdinal: this.trafficVoyage(actor) },
		);
		this.saveDirty();
		if (HULL_SPECS[actor.hullId].role === "capital")
			this.conductor.cue("capitalShip");
	}

	private surveyHold: SurveyHold = beginSurveyHold();
	deepCueRender: { x: number; y: number; facing: boolean; mouth: Vec3 } | null =
		null;

	fitPrototypeMiningLaser(writesNothing: boolean) {
		if (!writesNothing) return;
		const hardpoints = HULL_SPECS[this.commander.hull].slots.filter(
			(s) => s.kind === "hardpoint",
		);
		const key = prototypeMiningLaserSlot(hardpoints, this.commander.loadout);
		const slot = hardpoints.find((s) => s.key === key);
		if (!slot) return;
		const loadout = {
			...this.commander.loadout,
			[slot.key]: makeModule("mining-laser", slot.size),
		};
		this.commander = { ...this.commander, loadout };
	}

	private fieldRockSets(): FieldRocks[] {
		return this.fieldDraws.map((d) => ({ plan: d.plan, rocks: d.rocks }));
	}

	private rockRef(id: string): RockRef | null {
		const ref = resolveRock(
			this.fieldRockSets(),
			id,
			this.world.ship.pos,
			this.world.gameTime,
		);
		return ref && ref.distKm <= ROCK_DROP_KM ? ref : null;
	}

	private cycleRockTarget(): boolean {
		const front = frontRock(
			nearRocks(
				this.fieldRockSets(),
				this.world.ship.pos,
				this.world.gameTime,
				ROCK_DROP_KM,
			),
			this.world.ship.pos,
			this.weaponAim(),
		);
		if (!front) return false;
		this.targetId = front.id;
		return true;
	}

	private surveyFiguresFitted(): { rangeKm: number; dwellS: number } | null {
		let best: { rangeKm: number; dwellS: number } | null = null;
		for (const m of Object.values(this.commander.loadout)) {
			if (m.module !== "mining-laser") continue;
			const f = surveyFigures(m.size, m.grade);
			if (
				!best ||
				f.rangeKm > best.rangeKm ||
				(f.rangeKm === best.rangeKm && f.dwellS < best.dwellS)
			)
				best = f;
		}
		return best;
	}

	private rockDepositKey(ref: RockRef): DepositKey {
		return depositKey(
			this.world.system.record.index,
			ref.plan.id,
			ref.rock.slot,
		);
	}

	private rockDepositRow(ref: RockRef): DepositRow | undefined {
		const galaxy = this.world.system.record.galaxy;
		return this.commerceWorld.galaxies[galaxy].deposits.rows[
			this.rockDepositKey(ref)
		];
	}

	private rockContentsOf(ref: RockRef): RockContents {
		return rockContents(
			this.world.system.record.seed,
			ref.plan.slot,
			ref.plan.profile,
			ref.rock,
		);
	}

	private surveyBlock(ref: RockRef | null): string | null {
		if (!ref) return "NO ROCK";
		const figures = this.surveyFiguresFitted();
		if (!figures) return "NO MINING LASER";
		if (this.triggerHeld()) return "FIRING";
		if (ref.distKm > figures.rangeKm)
			return `OUT OF RANGE ${figures.rangeKm.toFixed(1)} KM`;
		if (
			edgeAngleOff(ref, this.world.ship.pos, this.weaponAim()) >
			(SURVEY.coneDeg * Math.PI) / 180
		)
			return "HOLD IN VIEW";
		return null;
	}

	private stepSurvey(dt: number) {
		const ref = isRockTargetId(this.targetId)
			? this.rockRef(this.targetId)
			: null;
		const figures = this.surveyFiguresFitted();
		const held = ref && this.surveyBlock(ref) === null ? ref.id : null;
		const dwellS = figures?.dwellS ?? SURVEY.dwellS;
		const before = this.surveyHold;
		this.surveyHold = stepSurveyHold(before, held, dt, dwellS);
		if (!ref || !surveyCompleted(before, this.surveyHold, dwellS)) return;
		this.putDepositRow(ref, {
			...this.rockDepositRow(ref),
			surveyedAt: this.world.gameTime,
		});
	}

	private gunFiredNow = false;
	miningBeam: {
		hit: { rockId: string; offset: Vec3 } | null;
		distKm: number;
		rays: {
			muzzleIndex: number;
			hit: { rockId: string; offset: Vec3 } | null;
		}[];
	} | null = null;
	private sparks: {
		rockId: string;
		offset: Vec3;
		vel: Vec3;
		bornAt: number;
	}[] = [];
	private sparkDebt = 0;
	private heatSpots = new Map<string, { offset: Vec3; at: number }>();
	chaseMiningRender = 0;
	impactRender: { x: number; y: number; r: number; sparks: number } | null =
		null;
	private cut: Cut = beginCut();
	fragments: Fragment[] = [];
	private fragmentSeq = 0;
	private miningNotice = { text: "", left: 0 };
	miningLog = {
		cutRockId: null as string | null,
		released: 0,
		waste: 0,
		taken: 0,
		lost: 0,
		refused: 0,
	};

	private minedHold(): { usedT: number; capacityT: number } {
		return (
			commanderOreBay(this.commander) ??
			commanderHold(
				this.commander,
				custodyTonnesAboard(this.requests, this.commerceWorld),
			)
		);
	}

	private get minedT(): number {
		return oreTonnes(this.commander.cargo);
	}

	private takeMinedOre(name: string, tonnes: number): void {
		this.adoptHoldings(
			applyHoldEvent(this.holdings(), this.commerceWorld, {
				kind: "scoop",
				commodity: name,
				tonnes,
			}),
		);
	}

	private sayMining(text: string) {
		this.miningNotice = { text, left: 3 };
	}

	private miningRays() {
		const group = this.armedFireGroup.current(this.fireGroups);
		const hardpoints = hardpointKeys(this.flownHull);
		const lasers = (group?.slots ?? []).flatMap((key) => {
			const m = this.commander.loadout[key];
			return m?.module === "mining-laser"
				? [
						{
							grade: m.grade,
							extractionTPerS: moduleRow(m).output.extractionTPerS,
							muzzleIndex: hardpoints.indexOf(key),
						},
					]
				: [];
		});
		return miningBeamRays(lasers, this.miningMuzzlesWorld(), this.nose());
	}

	private miningMuzzlesWorld(): Vec3[] {
		return muzzlesWorld(
			this.world.ship.pos,
			this.orientation,
			shipMuzzlesKm(this.flownHull, HULL_SPECS[this.flownHull].variant),
		);
	}

	private putDepositRow(ref: RockRef, row: DepositRow) {
		this.commerceWorld = setDepositRow(
			this.commerceWorld,
			this.world.system.record.galaxy,
			this.rockDepositKey(ref),
			row,
			this.world.gameTime,
		);
		this.saveDirty();
	}

	private rockShape(ref: RockRef): RockShape {
		const field = ROCK_ASSETS.heightfields.fields[rockArchetype(ref.rock)];
		const t = this.world.gameTime;
		return {
			toLocal: (v) => rockLocalVector(ref, v, t),
			toWorld: (v) => rockDirectionNow(ref, v, t),
			radiusAt: (d) => radiusAt(field, [d.x, d.y, d.z]),
		};
	}

	private stepExtraction(dt: number) {
		const now = this.world.gameTime;
		this.miningNotice.left = Math.max(0, this.miningNotice.left - dt);
		const fired = this.gunFiredNow ? this.miningRays() : [];
		this.miningLog.cutRockId = null;
		this.miningBeam = null;
		this.sparks = this.sparks.filter((k) => now - k.bornAt < SPARK_LIFE_S);
		if (fired.length > 0) {
			const near = nearRocks(
				this.fieldRockSets(),
				this.world.ship.pos,
				now,
				PLAYER_LASER_RANGE_KM,
			);
			const targets = near.map((r) => ({
				id: r.id,
				pos: r.pos,
				vel: r.vel,
				radiusKm: r.rock.radiusKm,
				shape: this.rockShape(r),
			}));
			const rays = fired.map((ray) => ({
				...ray,
				met: beamHit(ray.origin, ray.aim, targets, PLAYER_LASER_RANGE_KM),
			}));
			const { hit, cutting } = firstHitExtraction(rays);
			const ref = hit && near.find((r) => r.id === hit.id);
			this.miningBeam = {
				hit: null,
				distKm: PLAYER_LASER_RANGE_KM,
				rays: rays.map((r) => {
					const rock = r.met && near.find((n) => n.id === r.met?.id);
					return {
						muzzleIndex: r.muzzleIndex,
						hit:
							r.met && rock
								? { rockId: rock.id, offset: sub(r.met.point, rock.pos) }
								: null,
					};
				}),
			};
			if (hit && ref) {
				this.miningLog.cutRockId = ref.id;
				const offset = sub(hit.point, ref.pos);
				this.miningBeam = {
					...this.miningBeam,
					hit: { rockId: ref.id, offset },
					distKm: hit.distKm,
				};
				this.heatSpots.set(ref.id, { offset, at: now });
				this.sparkDebt += SPARK_RATE_PER_S * dt;
				for (; this.sparkDebt >= 1; this.sparkDebt--) {
					const n = hit.normal;
					const r = () => Math.random() * 2 - 1;
					const dir = normalizeOr(
						{ x: n.x + r() * 0.8, y: n.y + r() * 0.8, z: n.z + r() * 0.8 },
						n,
					);
					this.sparks.push({
						rockId: ref.id,
						offset,
						vel: scale(dir, SPARK_KMS * (0.4 + Math.random() * 0.6)),
						bornAt: now,
					});
				}
				const contents = this.rockContentsOf(ref);
				const row = this.rockDepositRow(ref);
				const taken =
					row?.surface === undefined
						? 0
						: debitAt(row.surface, row.at ?? 0, now);
				const step = stepCut(
					this.cut,
					ref.id,
					cutting.rate,
					oreShare(cutting.grade),
					dt,
					contents.surfaceT - taken,
				);
				this.cut = step.cut;
				if (step.depleted) this.sayMining("ROCK DEPLETED · WASTE ONLY");
				if (step.ore > 0)
					this.putDepositRow(ref, debitSurface(row, now, step.ore));
				const ore = { family: contents.family, grade: contents.grade };
				for (let i = 0; i < step.ore + step.waste; i++) {
					const n = this.fragmentSeq++;
					this.fragments.push(
						releaseFragment(
							`frag:${n}`,
							n,
							i < step.ore ? ore : null,
							hit,
							ref.pos,
							now,
						),
					);
				}
				this.miningLog.released += step.ore;
				this.miningLog.waste += step.waste;
			}
		}
		if (this.fragments.length === 0) return;
		this.fragments = this.fragments.map((f) => {
			const rock = this.fragmentRock(f.rockId);
			return rock ? pullFragment(f, rock, this.world.ship, now, dt) : f;
		});
		const scooped = stepFragments(
			this.fragments,
			this.world.ship,
			now,
			(f) => this.fragmentRock(f.rockId),
			this.flownCapacity(),
			() => this.condition.energy,
			(f) => {
				if (!f.ore) throw new Error("mining: scoop callback requires ore");
				const hold = this.minedHold();
				if (hold.usedT + 1 > hold.capacityT) return "hold-full";
				this.spendScoopCharge();
				const name = oreCargoName(f.ore.family, f.ore.grade);
				this.takeMinedOre(name, 1);
				return "taken";
			},
		);
		this.fragments = scooped.kept;
		this.miningLog.taken += scooped.taken.length;
		this.miningLog.lost += scooped.lost.length;
		this.miningLog.refused += scooped.refused.length;
		for (const f of scooped.taken)
			if (f.ore)
				this.sayMining(
					`SCOOPED 1 T ${oreCargoName(f.ore.family, f.ore.grade).toUpperCase()} · -${CANISTER_SCOOP_CHARGE_E} E`,
				);
		for (const { verdict } of scooped.refused)
			this.sayMining(FRAGMENT_REFUSAL_NOTICE[verdict]);
		if (scooped.lost.length)
			this.sayMining(`${scooped.lost.length} T LOST · FRAGMENT EXPIRED`);
	}

	private miningBeamSegments(beam: NonNullable<Game["miningBeam"]>) {
		const all = this.miningMuzzlesWorld();
		const nose = this.nose();
		return beam.rays.flatMap((ray) => {
			const muzzle = all[ray.muzzleIndex];
			if (!muzzle) return [];
			const rock = ray.hit && this.fragmentRock(ray.hit.rockId);
			const end =
				ray.hit && rock
					? add(rock.pos, ray.hit.offset)
					: add(muzzle, scale(nose, PLAYER_LASER_RANGE_KM));
			return [{ muzzle, end, hit: ray.hit !== null }];
		});
	}

	drill = {
		extension: 0,
		spin: 0,
		rotorRad: 0,
		powered: false,
		cut: beginDrillCut(),
		surfaceCut: { key: null as string | null, oreT: 0, wasteT: 0 },
		contact: null as DrillContact | null,
		rockId: null as string | null,
		stop: null as DrillStop | null,
		delivered: 0,
		face: null as Vec3 | null,
		contactPoint: null as Vec3 | null,
		feet: [] as {
			onRock: boolean;
			rockId: string | null;
			rockM: number | null;
			reachM: number;
			target: [number, number, number];
		}[],
		anchorWhy: "DEPLOYING" as ReturnType<typeof anchorAllowed>,
		holdRockId: null as string | null,
		grip: false,
		held: null as {
			rockId: string;
			from: { pos: Vec3; nose: Vec3; up: Vec3 };
			to: { pos: Vec3; nose: Vec3; up: Vec3 };
			at: number;
		} | null,
		fine: null as ReturnType<typeof fineReadout> | null,
	};
	drillLineRender: { line: string; readout: string | null } | null = null;
	private fineWas = false;
	private drillRocksCache: {
		t: number;
		pos: Vec3;
		rocks: readonly RockRef[];
	} | null = null;

	private nearDrillRocks(): readonly RockRef[] {
		const t = this.world.gameTime;
		const pos = this.world.ship.pos;
		const cache = this.drillRocksCache;
		if (
			cache &&
			cache.t === t &&
			cache.pos.x === pos.x &&
			cache.pos.y === pos.y &&
			cache.pos.z === pos.z
		)
			return cache.rocks;
		const rocks = nearRocks(this.fieldRockSets(), pos, t, FINE.rangeKm);
		this.drillRocksCache = { t, pos: { ...pos }, rocks };
		return rocks;
	}

	private fineCache: {
		t: number;
		value: ReturnType<Game["computeFineFrame"]>;
	} | null = null;

	private drillCutter() {
		return HULL_SPECS[this.flownHull].cutter ?? null;
	}

	private drillArmed(): boolean {
		return (
			this.drillCutter() !== null &&
			this.armedFireGroup.current(this.fireGroups)?.kind === "drill"
		);
	}

	private drillTriggerHeld(): boolean {
		return this.drillArmed() && this.drill.extension >= 1 && this.triggerHeld();
	}

	private rockTargets(near: readonly RockRef[]) {
		return near.map((r) => ({
			id: r.id,
			pos: r.pos,
			vel: r.vel,
			radiusKm: r.rock.radiusKm,
			shape: this.rockShape(r),
		}));
	}

	private surfaceVelocityAt(ref: RockRef, local: Vec3, t: number): Vec3 {
		const h = 0.05;
		return add(
			rockPose(ref.plan, ref.rock, t).vel,
			scale(
				sub(
					rockDirectionNow(ref, local, t + h),
					rockDirectionNow(ref, local, t - h),
				),
				1 / (2 * h),
			),
		);
	}

	private fineFrame() {
		const t = this.world.gameTime;
		if (this.fineCache?.t !== t)
			this.fineCache = { t, value: this.computeFineFrame() };
		return this.fineCache.value;
	}

	private computeFineFrame(): {
		frameId: string;
		label: string;
		velocityAt: (gameTime: number) => Vec3;
		rangeKm: number | null;
	} | null {
		const cutter = this.drillCutter();
		if (
			!cutter ||
			!this.drillArmed() ||
			this.leg.regime === "cruise" ||
			this.drill.held
		)
			return null;
		const t = this.world.gameTime;
		const ship = this.world.ship;
		const near = this.nearDrillRocks();
		if (near.length === 0) return null;
		const nose = this.nose();
		const face = drillFaceKm(
			ship.pos,
			nose,
			this.shipUp(),
			cutter,
			this.drill.extension,
		);
		const hit = beamHit(face, nose, this.rockTargets(near), FINE.rangeKm);
		const ref = (hit && near.find((r) => r.id === hit.id)) || near[0];
		const local = hit ? rockLocalVector(ref, sub(hit.point, ref.pos), t) : null;
		return {
			frameId: ref.id,
			label: local ? "ROCK SURFACE FRAME" : "ROCK FRAME",
			velocityAt: local
				? (gt) => this.surfaceVelocityAt(ref, local, gt)
				: (gt) => rockPose(ref.plan, ref.rock, gt).vel,
			rangeKm: hit && hit.id === ref.id ? hit.distKm : null,
		};
	}

	private syncFineThrottle(): boolean {
		const fine = this.fineFrame() !== null;
		if (fine !== this.fineWas) {
			this.leg.throttle = fine
				? rescaleThrottle(this.leg.throttle, ASSIST_CAP_KMS, FINE.surgeCapKms)
				: rescaleThrottle(this.leg.throttle, FINE.surgeCapKms, ASSIST_CAP_KMS);
			this.fineWas = fine;
		}
		return fine;
	}

	toggleDrillHold() {
		const cutter = this.drillCutter();
		if (!cutter) return;
		if (this.drill.held) {
			this.drill.held = null;
			this.sayMining("STRUTS RELEASED");
			return;
		}
		const ref = this.drill.holdRockId
			? this.rockRef(this.drill.holdRockId)
			: null;
		if (this.drill.anchorWhy !== "OK" || !ref) {
			this.sayMining(`STRUTS CANNOT ANCHOR · ${this.drill.anchorWhy}`);
			return;
		}
		const t = this.world.gameTime;
		const ship = this.world.ship;
		const local = (p: { pos: Vec3; nose: Vec3; up: Vec3 }) => ({
			pos: rockLocalVector(ref, sub(p.pos, ref.pos), t),
			nose: rockLocalVector(ref, p.nose, t),
			up: rockLocalVector(ref, p.up, t),
		});
		const from = local({ pos: ship.pos, nose: this.nose(), up: this.shipUp() });
		const seat = this.seatTarget(ref, cutter);
		this.drill.held = {
			rockId: ref.id,
			from,
			to: seat ? local(seat) : from,
			at: t,
		};
		this.sayMining(
			seat ? "STRUTS ANCHORING · DRAWING IN" : "STRUTS ANCHORED · HOLDING",
		);
	}

	private seatTarget(ref: RockRef, cutter: HullCutter) {
		const ship = this.world.ship;
		const nose = this.nose();
		const up = this.shipUp();
		const face = drillFaceKm(ship.pos, nose, up, cutter, 1);
		const target = this.rockTargets([ref]);
		const hit =
			beamHit(face, nose, target, ANCHOR.reachKm * 2) ??
			beamHit(
				face,
				normalizeOr(sub(ref.pos, face), nose),
				target,
				length(sub(ref.pos, face)),
			);
		return hit ? seatPose(hit.point, hit.normal, up, cutter) : null;
	}

	private applyDrillHold(flying: boolean) {
		const held = this.drill.held;
		if (!held) return;
		const ref = this.rockRef(held.rockId);
		if (!ref || !flying || !this.drillArmed()) {
			this.drill.held = null;
			this.sayMining("STRUTS RELEASED");
			return;
		}
		const t = this.world.gameTime;
		const s = seatBlend((t - held.at) / ANCHOR.seatS);
		const mix = (a: Vec3, b: Vec3) => add(scale(a, 1 - s), scale(b, s));
		const pos = mix(held.from.pos, held.to.pos);
		this.world.ship.pos = add(ref.pos, rockDirectionNow(ref, pos, t));
		this.world.ship.vel = this.surfaceVelocityAt(ref, pos, t);
		this.setAttitude(
			rockDirectionNow(ref, mix(held.from.nose, held.to.nose), t),
			rockDirectionNow(ref, mix(held.from.up, held.to.up), t),
		);
		this.leg.rates = { pitch: 0, yaw: 0, roll: 0 };
		this.leg.throttle = 0;
	}

	private drillSeating(): number | null {
		const held = this.drill.held;
		if (!held || held.from === held.to) return null;
		const s = (this.world.gameTime - held.at) / ANCHOR.seatS;
		return s < 1 ? s : null;
	}

	private stepDrill(dt: number) {
		const cutter = this.drillCutter();
		if (!cutter) return;
		const now = this.world.gameTime;
		const ship = this.world.ship;
		const flying =
			flightLive(this.dock.phase) && !collisionExempt(this.dock.phase);
		const armed = this.drillArmed();
		if (
			!armed &&
			this.drill.extension <= 0 &&
			this.drill.spin <= 0 &&
			!this.drill.held
		) {
			this.audio.drill(0, 0);
			return;
		}
		this.applyDrillHold(flying);
		const nose = this.nose();
		const up = this.shipUp();
		const near = this.nearDrillRocks();
		const targets = this.rockTargets(near);
		const room = beamHit(
			drillFaceKm(ship.pos, nose, up, cutter, 0),
			nose,
			targets,
			cutter.feedTravelKm + 0.01,
		);
		this.drill.extension = stepFeed(
			this.drill.extension,
			flying && armed,
			dt,
			room?.distKm ?? Number.POSITIVE_INFINITY,
			cutter,
		);
		this.drill.spin = stepSpin(this.drill.spin, this.drill.powered, dt);
		this.drill.rotorRad =
			(this.drill.rotorRad + DRILL.rotorRadPerS * this.drill.spin * dt) %
			(2 * Math.PI);
		const face = drillFaceKm(ship.pos, nose, up, cutter, this.drill.extension);
		this.drill.face = face;
		const hit =
			this.drill.extension > 0 ? beamHit(face, nose, targets, 0.05) : null;
		const ref = hit ? (near.find((r) => r.id === hit.id) ?? null) : null;
		let surfaceVel = ship.vel;
		let deepMouth: Vec3 | null = null;
		if (ref && hit) {
			surfaceVel = this.surfaceVelocityAt(
				ref,
				rockLocalVector(ref, sub(hit.point, ref.pos), now),
				now,
			);
			const dir = this.rockContentsOf(ref).deepDir;
			deepMouth = dir ? rockDirectionNow(ref, dir, now) : null;
		}
		this.stepStruts(
			cutter,
			near,
			targets,
			ref,
			surfaceVel,
			hit?.distKm ?? null,
		);
		const fine = this.fineFrame();
		this.drill.fine = fine
			? fineReadout(nose, ship.vel, fine.velocityAt(now), fine.rangeKm)
			: null;
		const contact = drillContact({
			extension: this.drill.extension,
			nose,
			faceVel: this.drill.held ? surfaceVel : ship.vel,
			hit: hit && { point: hit.point, normal: hit.normal, distKm: hit.distKm },
			surfaceVel,
			rockCentre: ref?.pos ?? ship.pos,
			deepMouth,
		});
		this.drill.contact = contact;
		this.drill.rockId = ref?.id ?? null;
		this.drill.contactPoint = hit?.point ?? null;
		const triggered = this.drillTriggerHeld();
		const touching = contact.block === null ? ref : null;
		this.drill.stop = null;
		if (!touching || !hit) {
			this.drill.cut = beginDrillCut();
			this.drill.surfaceCut = { key: null, oreT: 0, wasteT: 0 };
			this.audio.drill(this.drill.spin, 0);
			return;
		}
		const contents = this.rockContentsOf(touching);
		const name = oreCargoName(contents.family, contents.grade);
		const { tonnes, waste, stop } = this.drillExtract(touching, contact, dt);
		this.drill.stop = triggered ? stop : null;
		if (tonnes > 0) {
			this.takeMinedOre(name, tonnes);
			this.drill.delivered += tonnes;
			this.sayMining(
				`DRILLED ${tonnes} T ${name.toUpperCase()} · ${contact.deposit === "deep" ? "DEEP" : "SURFACE"}`,
			);
		}
		for (let i = 0; i < waste; i++) {
			const n = this.fragmentSeq++;
			this.fragments.push(
				releaseFragment(
					`frag:${n}`,
					n,
					null,
					{
						id: touching.id,
						point: hit.point,
						normal: hit.normal,
						distKm: hit.distKm,
					},
					touching.pos,
					now,
				),
			);
		}
		if (this.drill.stop === "HOLD FULL")
			this.sayMining("HOLD FULL · DRILL STOPPED");
		else if (this.drill.stop === "DEPLETED")
			this.sayMining(
				contact.deposit === "deep"
					? "DEEP DEPOSIT EXHAUSTED · DRILL STOPPED"
					: "SURFACE ORE EXHAUSTED · WASTE ONLY",
			);
		else if (this.drill.stop === "NO POWER")
			this.sayMining(
				this.condition.heatLocked ? "DRILL HEAT LOCKED" : "DRILL · NO ENERGY",
			);
		const cutting =
			this.drill.powered &&
			this.drill.spin > 0 &&
			stop !== "HOLD FULL" &&
			stop !== "NO POWER";
		this.audio.drill(this.drill.spin, cutting ? this.drill.spin : 0);
		if (!cutting) return;
		this.emitDrillSparks(touching, hit, surfaceVel, dt);
	}

	private drillExtract(touching: RockRef, contact: DrillContact, dt: number) {
		const now = this.world.gameTime;
		const row = this.rockDepositRow(touching);
		const hold = this.minedHold();
		const holdFreeT = hold.capacityT - hold.usedT;
		const powered = this.drill.powered;
		let tonnes = 0;
		let waste = 0;
		let stop: DrillStop | null;
		if (contact.deposit === "deep") {
			this.drill.surfaceCut = { key: null, oreT: 0, wasteT: 0 };
			const step = stepDrillCut(this.drill.cut, {
				key: touching.id,
				powered,
				spin: this.drill.spin,
				rateTPerS: DRILL.rateTPerS,
				dt,
				holdFreeT,
				reserveLeftT: this.reserveLeftT(touching, "deep"),
			});
			this.drill.cut = step.cut;
			stop = step.stop;
			tonnes = step.tonnes;
			if (tonnes > 0) this.putDepositRow(touching, debitDeep(row, now, tonnes));
		} else {
			this.drill.cut = beginDrillCut();
			const step = stepDrillSurface(this.drill.surfaceCut, {
				key: touching.id,
				powered,
				spin: this.drill.spin,
				rateTPerS: DRILL.rateTPerS,
				dt,
				holdFreeT,
				reserveLeftT: this.reserveLeftT(touching, "surface"),
			});
			this.drill.surfaceCut = step.cut;
			stop = step.stop;
			tonnes = step.ore;
			waste = step.waste;
			if (tonnes > 0)
				this.putDepositRow(touching, debitSurface(row, now, tonnes));
		}
		return { tonnes, waste, stop };
	}

	private emitDrillSparks(
		touching: RockRef,
		hit: NonNullable<ReturnType<typeof beamHit>>,
		surfaceVel: Vec3,
		dt: number,
	) {
		const now = this.world.gameTime;
		const offset = sub(hit.point, touching.pos);
		this.heatSpots.set(touching.id, { offset, at: now });
		this.sparkDebt += SPARK_RATE_PER_S * this.drill.spin * dt;
		for (; this.sparkDebt >= 1; this.sparkDebt--) {
			const n = hit.normal;
			const r = () => Math.random() * 2 - 1;
			const dir = normalizeOr(
				{ x: n.x + r() * 1.2, y: n.y + r() * 1.2, z: n.z + r() * 1.2 },
				n,
			);
			this.sparks.push({
				rockId: touching.id,
				offset,
				vel: add(
					sub(surfaceVel, touching.vel),
					scale(dir, SPARK_KMS * 0.3 * (0.4 + Math.random() * 0.6)),
				),
				bornAt: now,
			});
		}
	}

	private stepStruts(
		cutter: HullCutter,
		near: readonly RockRef[],
		targets: ReturnType<Game["rockTargets"]>,
		cutRock: RockRef | null,
		cutSurfaceVel: Vec3,
		faceGapKm: number | null,
	) {
		const ship = this.world.ship;
		const nose = this.nose();
		const up = this.shipUp();
		const frame = longwallFrame(cutter);
		const nearest = cutRock ?? near[0] ?? null;
		const grip =
			nearest !== null && nearest.rock.radiusKm <= ANCHOR.gripRadiusKm
				? nearest
				: null;
		this.drill.grip = grip !== null;
		this.drill.feet = [0, 1, 2, 3].map((i) => {
			const reach = strutReach(i);
			const base = shipPointKm(ship.pos, nose, up, frame.toShip(reach.base));
			const study = shipPointKm(ship.pos, nose, up, frame.toShip(reach.foot));
			const column = shipPointKm(
				ship.pos,
				nose,
				up,
				frame.toShip([reach.foot[0], reach.foot[1], reach.base[2]]),
			);
			const seen =
				this.drill.extension <= 0
					? null
					: grip
						? beamHit(
								study,
								normalizeOr(sub(grip.pos, study), nose),
								this.rockTargets([grip]),
								length(sub(grip.pos, study)),
							)
						: beamHit(column, nose, targets, (reach.reachM * 2) / 1000);
			const seenM = seen ? length(sub(seen.point, base)) * 1000 : null;
			const met = seen && seenM !== null && seenM <= reach.reachM ? seen : null;
			return {
				onRock: met !== null && this.drill.extension >= 1,
				rockId: met?.id ?? null,
				rockM: seenM,
				reachM: reach.reachM,
				target: met
					? frame.toExport(shipFrameM(ship.pos, nose, up, met.point))
					: reach.foot,
			};
		});
		const counts = new Map<string, number>();
		for (const f of this.drill.feet)
			if (f.onRock && f.rockId)
				counts.set(f.rockId, (counts.get(f.rockId) ?? 0) + 1);
		const rockId =
			cutRock?.id ?? [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
		const rock = rockId ? (near.find((r) => r.id === rockId) ?? null) : null;
		this.drill.holdRockId = rock?.id ?? null;
		const frameVel = !rock
			? ship.vel
			: rock.id === cutRock?.id
				? cutSurfaceVel
				: this.surfaceVelocityAt(
						rock,
						rockLocalVector(rock, sub(ship.pos, rock.pos), this.world.gameTime),
						this.world.gameTime,
					);
		this.drill.anchorWhy = this.drill.held
			? "OK"
			: anchorAllowed({
					extension: this.drill.extension,
					faceGapKm: rock && rock.id === cutRock?.id ? faceGapKm : null,
					feetOnRock: rockId ? (counts.get(rockId) ?? 0) : 0,
					relKms: length(sub(ship.vel, frameVel)),
				});
	}

	private reserveLeftT(ref: RockRef, kind: "deep" | "surface"): number {
		const contents = this.rockContentsOf(ref);
		const row = this.rockDepositRow(ref);
		const debit = row?.[kind];
		return (
			(kind === "deep" ? contents.deepT : contents.surfaceT) -
			(debit === undefined
				? 0
				: debitAt(debit, row?.at ?? 0, this.world.gameTime))
		);
	}

	drillLine(): { line: string; readout: string | null; ok: boolean } {
		const d = this.drill;
		const c = d.contact;
		const pct = Math.round(d.extension * 100);
		const m = (km: number | null) =>
			km === null ? "-" : (km * 1000).toFixed(1);
		const feet = d.feet.filter((f) => f.onRock).length;
		const seating = this.drillSeating();
		const struts = d.held
			? seating !== null
				? `STRUTS DRAWING IN ${Math.round(seating * 100)}%`
				: "ANCHORED · PRESS 4 TO RELEASE"
			: d.extension >= 1
				? `${d.grip ? "GRIP" : "FEET"} ${feet}/4 · ${d.anchorWhy === "OK" ? "PRESS 4 TO ANCHOR" : d.anchorWhy}`
				: "";
		let fine: string | null = null;
		if (this.view === "chase" && d.fine) {
			const figures = fineFigures(d.fine);
			fine = `FINE${figures.range === null ? "" : ` · RANGE ${figures.range} M`} · CLOSE ${figures.close} · SLIDE ${figures.slide} M/S`;
		}
		const contactFigures =
			c && c.gapKm !== null
				? `GAP ${m(c.gapKm)} M · ${Math.round(c.alignDeg ?? 0)}°${c.mouthDeg === null ? "" : ` · MOUTH ${Math.round(c.mouthDeg)}°`}`
				: null;
		const readout =
			[fine, contactFigures, struts].filter(Boolean).join(" · ") || null;
		if (d.extension <= 0)
			return {
				line: !this.drillArmed()
					? "DRILL STOWED · ARM BUILT-IN DRILL"
					: "DRILL STOWED · NO ROOM AHEAD",
				readout,
				ok: false,
			};
		if (d.extension < 1)
			return { line: `DRILL DEPLOYING ${pct}%`, readout, ok: false };
		if (!c || c.block !== null) {
			const why = c?.block ?? "NO ROCK";
			const figure =
				why === "OUT OF REACH"
					? ` ${m(c?.gapKm ?? null)} M`
					: why === "ALIGN"
						? ` ${Math.round(c?.alignDeg ?? 0)}°`
						: why === "CLOSING"
							? ` ${m(c?.closingKms ?? null)} M/S`
							: why === "SLIDING"
								? ` ${m(c?.slideKms ?? null)} M/S`
								: "";
			return { line: `DRILL DEPLOYED · ${why}${figure}`, readout, ok: false };
		}
		const ref = d.rockId ? this.rockRef(d.rockId) : null;
		const deep = c.deposit === "deep";
		const left = ref ? this.reserveLeftT(ref, deep ? "deep" : "surface") : 0;
		const state = d.stop
			? d.stop
			: d.powered
				? `CUTTING ${(DRILL.rateTPerS * d.spin).toFixed(2)} T/S`
				: "HOLD TRIGGER";
		return {
			line: `DRILL CONTACT ${deep ? "DEEP" : "SURFACE"} · ${state} · ${left} T LEFT · ${d.delivered} T DRILLED`,
			readout,
			ok: true,
		};
	}

	private drawDrill(
		ctx: CanvasRenderingContext2D,
		camPos: Vec3,
		place: (dir: Vec3) => { x: number; y: number; on: boolean } | null,
		w: number,
		h: number,
	) {
		if (!this.drillCutter()) return;
		const { line, readout, ok } = this.drillLine();
		ctx.save();
		ctx.textAlign = "center";
		const y = h * 0.38;
		const width = Math.min(
			w - 20,
			Math.max(
				ctx.measureText(line).width,
				ctx.measureText(readout ?? "").width,
			) + 16,
		);
		ctx.fillStyle = "rgba(1, 5, 8, .85)";
		ctx.fillRect((w - width) / 2, y - 12, width, readout ? 34 : 18);
		ctx.fillStyle = ok ? "rgba(150, 255, 170, .95)" : "rgba(255, 210, 140, .9)";
		ctx.fillText(line, w / 2, y, w - 36);
		if (readout) ctx.fillText(readout, w / 2, y + 16, w - 36);
		const point = this.drill.contactPoint;
		if (point && this.drill.extension > 0) {
			const at = place(normalizeOr(sub(point, camPos), { x: 0, y: 0, z: -1 }));
			if (at?.on) {
				ctx.strokeStyle = ctx.fillStyle;
				ctx.lineWidth = ok ? 2.5 : 1.5;
				ctx.beginPath();
				ctx.arc(at.x, at.y, ok ? 12 : 8, 0, 2 * Math.PI);
				ctx.stroke();
			}
		}
		ctx.restore();
		this.drillLineRender = { line, readout };
	}

	private poseDrillMesh() {
		const cutter = HULL_SPECS[this.flownHull].cutter;
		if (!cutter) return;
		poseLongwallDrill(
			this.shipMesh,
			cutter,
			this.drill.extension,
			this.drill.rotorRad,
			this.drill.feet.map((foot) => foot?.target),
		);
	}

	private drawImpact(
		ctx: CanvasRenderingContext2D,
		camPos: Vec3,
		place: (dir: Vec3) => { x: number; y: number; on: boolean } | null,
		h: number,
	) {
		const now = this.world.gameTime;
		const pxPerRadian = h / ((this.nearCamera.fov * Math.PI) / 180);
		const anchors = new Map<string, Anchor | null>();
		const anchorOf = (rockId: string) => {
			if (!anchors.has(rockId)) anchors.set(rockId, this.fragmentRock(rockId));
			return anchors.get(rockId) ?? null;
		};
		const at = (rockId: string, offset: Vec3) => {
			const rock = anchorOf(rockId);
			if (!rock) return null;
			const pos = add(rock.pos, offset);
			const to = sub(pos, camPos);
			const p = place(normalizeOr(to, { x: 0, y: 0, z: -1 }));
			return p?.on ? { ...p, d: length(to), rock, pos } : null;
		};
		ctx.save();
		ctx.globalCompositeOperation = "lighter";
		for (const [rockId, spot] of this.heatSpots) {
			const age = now - spot.at;
			if (age > HEAT_GLOW_S) {
				this.heatSpots.delete(rockId);
				continue;
			}
			const p = at(rockId, spot.offset);
			if (!p) continue;
			const r = impactRadiusPx(p.d, pxPerRadian) * 0.8;
			const a = 0.55 * (1 - age / HEAT_GLOW_S);
			const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
			g.addColorStop(0, `rgba(255, 120, 30, ${a})`);
			g.addColorStop(1, "rgba(255, 60, 0, 0)");
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
			ctx.fill();
		}
		let drawn = 0;
		ctx.lineCap = "round";
		const hullSource =
			this.view === "cockpit" && this.sparks.length > 0
				? cockpitHullSource(this.shipMesh)
				: null;
		let occlusion = null;
		if (hullSource) {
			const inverse = this.orientation.clone().invert();
			const local = (p: Vec3) =>
				new THREE.Vector3(
					p.x - this.world.ship.pos.x,
					p.y - this.world.ship.pos.y,
					p.z - this.world.ship.pos.z,
				).applyQuaternion(inverse);
			occlusion = {
				hit: cockpitHullBlocker(this.shipMesh, hullSource),
				eye: local(camPos),
				local,
			};
		}
		for (const k of this.sparks) {
			const age = now - k.bornAt;
			const rock = anchorOf(k.rockId);
			if (!rock) continue;
			const head = add(rock.pos, add(k.offset, scale(k.vel, age)));
			const tail = add(
				rock.pos,
				add(k.offset, scale(k.vel, Math.max(0, age - SPARK_TRAIL_S))),
			);
			const a = place(normalizeOr(sub(head, camPos), { x: 0, y: 0, z: -1 }));
			const b = place(normalizeOr(sub(tail, camPos), { x: 0, y: 0, z: -1 }));
			if (!a?.on || !b) continue;
			const segments = occlusion
				? occlusion.hit.visibleSegments(
						occlusion.eye,
						occlusion.local(tail),
						occlusion.local(head),
					)
				: [[0, 1]];
			const life = 1 - age / SPARK_LIFE_S;
			ctx.strokeStyle = `rgba(255, ${Math.round(150 + 90 * life)}, ${Math.round(60 * life)}, ${life})`;
			ctx.lineWidth = 1 + life;
			ctx.beginPath();
			for (const [start, end] of segments) {
				const project = (t: number) =>
					place(
						normalizeOr(sub(add(tail, scale(sub(head, tail), t)), camPos), {
							x: 0,
							y: 0,
							z: -1,
						}),
					);
				const from = start === 0 ? b : project(start);
				const to = end === 1 ? a : project(end);
				if (!from || !to) continue;
				const dx = to.x - from.x;
				const dy = to.y - from.y;
				const distance = Math.hypot(dx, dy);
				const margin = ctx.lineWidth / 2 + 1;
				const insetStart = start > 0 ? margin : 0;
				const insetEnd = end < 1 ? margin : 0;
				if (distance < insetStart + insetEnd) continue;
				const inverseLength = distance > 0 ? 1 / distance : 0;
				ctx.moveTo(
					from.x + dx * inverseLength * insetStart,
					from.y + dy * inverseLength * insetStart,
				);
				ctx.lineTo(
					to.x - dx * inverseLength * insetEnd,
					to.y - dy * inverseLength * insetEnd,
				);
			}
			ctx.stroke();
			if (segments.length > 0) drawn++;
		}
		const beam = this.miningBeam;
		if (beam?.hit) {
			const p = at(beam.hit.rockId, beam.hit.offset);
			if (p) {
				const flicker = 0.75 + 0.25 * Math.random();
				const r = impactRadiusPx(p.d, pxPerRadian) * flicker;
				const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
				g.addColorStop(0, "rgba(255, 255, 235, 1)");
				g.addColorStop(0.25, "rgba(255, 200, 90, .9)");
				g.addColorStop(1, "rgba(255, 90, 10, 0)");
				ctx.fillStyle = g;
				ctx.beginPath();
				ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
				ctx.fill();
				ctx.globalCompositeOperation = "source-over";
				ctx.font = "11px Menlo, monospace";
				ctx.fillStyle = "rgba(255, 200, 120, .9)";
				ctx.textAlign = "right";
				ctx.fillText(
					`CUTTING ${p.d < 1 ? `${Math.round(p.d * 1000)} M` : `${p.d.toFixed(1)} KM`}`,
					p.x - r - 6,
					p.y + 4,
				);
				this.impactRender = { x: p.x, y: p.y, r, sparks: drawn };
			}
		}
		ctx.restore();
	}

	private fragmentRock(rockId: string): Anchor | null {
		const ref = this.rockRef(rockId);
		return ref ? { pos: ref.pos, vel: ref.vel } : null;
	}

	fragmentPlaces(): (Fragment & Anchor)[] {
		const now = this.world.gameTime;
		const rocks = new Map<string, Anchor | null>();
		const out: (Fragment & Anchor)[] = [];
		for (const f of this.fragments) {
			if (!rocks.has(f.rockId))
				rocks.set(f.rockId, this.fragmentRock(f.rockId));
			const rock = rocks.get(f.rockId);
			if (rock) out.push({ ...f, ...fragmentAt(f, rock, now) });
		}
		return out;
	}

	private drawFragments(
		ctx: CanvasRenderingContext2D,
		camPos: Vec3,
		place: (dir: Vec3) => { x: number; y: number; on: boolean } | null,
		w: number,
		h: number,
	) {
		const ship = this.world.ship;
		let nearest: { f: Fragment & Anchor; d: number } | null = null;
		ctx.save();
		for (const f of this.fragmentPlaces()) {
			const to = sub(f.pos, camPos);
			const d = length(to);
			if (d > PLAYER_LASER_RANGE_KM * 1.5) continue;
			const at = place(normalizeOr(to, { x: 0, y: 0, z: -1 }));
			if (!at?.on) continue;
			const r = f.ore ? 4 : 2;
			ctx.fillStyle = f.ore
				? FRAGMENT_CSS[f.ore.family]
				: "rgba(150, 150, 150, .6)";
			ctx.beginPath();
			ctx.moveTo(at.x, at.y - r);
			ctx.lineTo(at.x + r, at.y);
			ctx.lineTo(at.x, at.y + r);
			ctx.lineTo(at.x - r, at.y);
			ctx.closePath();
			ctx.fill();
			if (f.ore && (!nearest || d < nearest.d)) nearest = { f, d };
			if (f.ore && nearest?.f === f)
				this.fragmentRender = { x: at.x, y: at.y, id: f.id };
		}
		ctx.font = "11px Menlo, monospace";
		if (nearest) {
			const at = place(
				normalizeOr(sub(nearest.f.pos, camPos), { x: 0, y: 0, z: -1 }),
			);
			if (at?.on) {
				const closing = length(sub(nearest.f.vel, ship.vel));
				ctx.strokeStyle = FRAGMENT_CSS[nearest.f.ore?.family ?? "silicate"];
				ctx.lineWidth = 1.5;
				ctx.strokeRect(at.x - 8, at.y - 8, 16, 16);
				ctx.fillStyle = ctx.strokeStyle;
				ctx.fillText(
					`${Math.round(nearest.d * 1000)} M · ${Math.round(closing * 1000)} M/S`,
					at.x + 12,
					at.y + 4,
				);
			}
		}
		ctx.textAlign = "center";
		ctx.fillStyle = "rgba(255, 210, 140, .9)";
		const line = this.oreLine();
		if (this.view !== "cockpit") {
			ctx.fillText(line, w / 2, h * 0.7);
			if (this.miningNotice.left > 0)
				ctx.fillText(this.miningNotice.text, w / 2, h * 0.7 - 16);
		}
		ctx.restore();
		this.miningLineRender = {
			line,
			notice: this.miningNotice.left > 0 ? this.miningNotice.text : null,
		};
	}

	fragmentRender: { x: number; y: number; id: string } | null = null;
	miningLineRender: { line: string; notice: string | null } | null = null;

	private drawDeepDepositCue(
		ctx: CanvasRenderingContext2D,
		camPos: Vec3,
		place: (dir: Vec3) => { x: number; y: number; on: boolean } | null,
	) {
		if (!isRockTargetId(this.targetId)) return;
		const ref = this.rockRef(this.targetId);
		if (!ref) return;
		const reading = surveyReading(
			this.rockContentsOf(ref),
			this.rockDepositRow(ref),
			this.world.gameTime,
			SURVEY_LIFETIME_H,
		);
		if (!reading?.deepDir) return;
		const d = rockDirectionNow(ref, reading.deepDir, this.world.gameTime);
		const r = ref.rock.radiusKm * this.rockShape(ref).radiusAt(reading.deepDir);
		const mouth = {
			x: ref.pos.x + d.x * r,
			y: ref.pos.y + d.y * r,
			z: ref.pos.z + d.z * r,
		};
		const facing =
			d.x * (camPos.x - mouth.x) +
				d.y * (camPos.y - mouth.y) +
				d.z * (camPos.z - mouth.z) >
			0;
		const at = place(normalizeOr(sub(mouth, camPos), d));
		if (!at?.on) return;
		ctx.save();
		ctx.strokeStyle = facing
			? "rgba(255, 176, 64, .95)"
			: "rgba(255, 176, 64, .4)";
		ctx.fillStyle = ctx.strokeStyle;
		ctx.lineWidth = 2;
		ctx.setLineDash(facing ? [] : [3, 3]);
		ctx.beginPath();
		ctx.arc(at.x, at.y, 7, 0, Math.PI * 2);
		ctx.stroke();
		ctx.font = "11px Menlo, monospace";
		ctx.textAlign = "center";
		ctx.textBaseline = "top";
		ctx.fillText(facing ? "DEEP" : "DEEP · FAR SIDE", at.x, at.y + 18);
		ctx.restore();
		this.deepCueRender = { x: at.x, y: at.y, facing, mouth };
	}

	private surveyDesignation(
		id: string,
		ref: RockRef | null = this.rockRef(id),
	): string {
		if (!ref) return "ROCK · OUT OF RANGE";
		const reading = surveyReading(
			this.rockContentsOf(ref),
			this.rockDepositRow(ref),
			this.world.gameTime,
			SURVEY_LIFETIME_H,
		);
		if (reading) {
			const deep = reading.deepDir ? ` · DEEP ${reading.deepLeftT} T` : "";
			return `${reading.family.toUpperCase()} ${GRADE_NAME[reading.grade]} · ${reading.surfaceLeftT} T${deep}`;
		}
		const figures = this.surveyFiguresFitted();
		if (this.surveyHold.key === id && figures && this.surveyHold.chargeS > 0)
			return `ROCK · SURVEYING ${Math.floor((this.surveyHold.chargeS / figures.dwellS) * 100)}%`;
		return `ROCK · ${this.surveyBlock(ref) ?? "SURVEYING 0%"}`;
	}

	surveyState() {
		const ref = isRockTargetId(this.targetId)
			? this.rockRef(this.targetId)
			: null;
		return {
			figures: this.surveyFiguresFitted(),
			hold: this.surveyHold,
			target: ref
				? { id: ref.id, distKm: ref.distKm, radiusKm: ref.rock.radiusKm }
				: null,
			block: ref ? this.surveyBlock(ref) : null,
			designation: ref ? this.surveyDesignation(ref.id) : null,
			contents: ref ? this.rockContentsOf(ref) : null,
			row: ref ? (this.rockDepositRow(ref) ?? null) : null,
			near: nearRocks(
				this.fieldRockSets(),
				this.world.ship.pos,
				this.world.gameTime,
			)
				.slice(0, ROCK_CYCLE_MAX)
				.map((r) => ({ id: r.id, distKm: r.distKm })),
		};
	}

	/** What the pilot has recorded about this carrier, re-derived from the row's
	 *  own clock and voyage. `null` is F8's `UNKNOWN`. */
	private recordedReading(actor: TrafficActor): CarrierReading | null {
		const record = this.trafficHomeRecord(actor);
		const row = readKnowledge(
			this.commerceWorld.galaxies[record.galaxy],
			actor.key,
		);
		return carrierReading({
			systemSeed: record.seed,
			key: actor.key,
			row,
			holdT: fittedCapacity(
				actor.hullId,
				this.npcFitFor(
					actor.hullId,
					actor.key,
					row?.scan?.observedInstanceOrdinal,
				),
			).holdT,
			government: record.government,
			gameTime: this.world.gameTime,
		});
	}

	/** The standing the pilot recorded for this carrier, and nothing else.
	 *
	 *  **The presentation loop asks for the standing alone.** It runs over every
	 *  carrier in the system each frame, and the full reading also derives the
	 *  manifest — an RNG draw over the hold for a string this loop never prints
	 *  (sage #384 round 1). The reading the panel wants stays `recordedReading`.
	 */
	private recordedStanding(actor: TrafficActor): CarrierStanding | null {
		const record = this.world.system.record;
		const row = readKnowledge(
			this.commerceWorld.galaxies[record.galaxy],
			actor.key,
		);
		const scan = row?.scan;
		if (!scan) return null;
		return carrierStanding(
			this.trafficHomeRecord(actor).seed,
			actor.key,
			scan.observedInstanceOrdinal,
			scan.observedAt,
		);
	}

	/** The scan facts the designation cell and the console share.
	 *
	 *  **Memoised per frame, keyed on every input.** Both surfaces want the same
	 *  standing, manifest and drawn name every frame, and the manifest is an RNG
	 *  draw: deriving it twice for one target bought a second draw of the same
	 *  figures (sage #384 round 1). The key is the target's identity, the world
	 *  clock, the charge, whether the module is fitted, and the recorded row's
	 *  stamp — so a memo cannot outlive the frame it was true in, and a caller
	 *  handing over a different body, which is what a probe does with a synthetic
	 *  contact, recomputes instead of inheriting the selected ship's reading.
	 *  `fitted` is in the key because the probe that fits and un-fits the module
	 *  between two reads on one frozen clock found it missing, and printed
	 *  `NO SCANNER` at a pilot who had just bought one.
	 */
	private scanReadout(target: Body | null): ScanFacts {
		const stamp = this.scanStamp(target);
		const fitted = scanFitted(equipmentNames(this.commander.loadout));
		// Computed before the memo is consulted, and part of its key: the cue is
		// the one input that moves with the ship rather than with the clock, so a
		// frame that turned the sight off a carrier without the clock moving must
		// not be served the reading taken while it was on.
		const standoff = this.scanStandoffNow(target);
		const trigger = this.scanTrigger();
		const active = trigger.armed && trigger.held;
		const memo = this.leg.scanFacts;
		if (
			memo !== null &&
			memo.target === target &&
			memo.gameTime === this.world.gameTime &&
			memo.chargeS === this.leg.scanHold.chargeS &&
			memo.fitted === fitted &&
			memo.active === active &&
			memo.standoff === standoff &&
			memo.stamp === stamp
		)
			return memo.facts;
		const facts = this.computeScanFacts(target, standoff, active);
		this.leg.scanFacts = {
			active,
			target,
			gameTime: this.world.gameTime,
			chargeS: this.leg.scanHold.chargeS,
			fitted,
			standoff,
			stamp,
			facts,
		};
		return facts;
	}

	/** Why the sight is not holding this carrier, in geometry alone. The cell
	 *  decides whether to show it; this answers the question without deciding
	 *  anything about the target being scannable, so it cannot drift out of step
	 *  with the predicate `stepScan` uses — both call the same two functions. */
	private scanStandoffNow(target: Body | null): ScanStandoff | null {
		if (!target || !isDisplayContact(target)) return null;
		const aim = this.weaponAim();
		const toTarget = sub(target.pos, this.world.ship.pos);
		return scanStandoff(
			length(toTarget),
			aim,
			normalizeOr(toTarget, aim),
			this.scannerFigures().scanRangeKm,
		);
	}

	/** The fitted identity and long-range scanners' figures (#977), read off
	 *  the loadout the presence checks read: a 1E is the stock 400 km, 5 s
	 *  and 2,500 km. */
	private scannerFigures() {
		const { scanRangeKm, scanChargeS, signalRangeKm } = fittedCapacity(
			this.commander.hull,
			this.commander.loadout,
		);
		return { scanRangeKm, scanChargeS, signalRangeKm };
	}

	/** The recorded scan row's stamp for this target, or -1. A map lookup, paid
	 *  once per frame the memo is consulted, which is what makes the memo's key
	 *  cheap enough to be honest about. */
	private scanStamp(target: Body | null): number {
		const actor = this.scanSubject(target);
		if (!actor) return -1;
		return (
			readKnowledge(
				this.commerceWorld.galaxies[this.world.system.record.galaxy],
				actor.key,
			)?.scan?.observedAt ?? -1
		);
	}

	private computeScanFacts(
		target: Body | null,
		standoff: ScanStandoff | null,
		active: boolean,
	): ScanFacts {
		const actor = this.scanSubject(target);
		const reading = actor ? this.recordedReading(actor) : null;
		const scannable = actor !== undefined;
		const refusal = scanRefusal(
			scanFitted(equipmentNames(this.commander.loadout)),
			scannable,
		);
		// A completed charge sits at the ceiling, so the progress is only a
		// charge while it is still running: after that the cell shows the
		// standing the pilot earned, not a number stuck at 100.
		// **`chargeS > 0` is load-bearing.** A hold at zero has not started, and
		// printing its progress reads as `SCANNING 0%` on a ship nobody is
		// scanning — which is worse than `UNKNOWN`, because it tells the pilot a
		// scan is underway when the nose is simply not on the target.
		const { scanChargeS } = this.scannerFigures();
		const progress =
			active &&
			!refusal &&
			scannable &&
			this.leg.scanHold.chargeS > 0 &&
			this.leg.scanHold.chargeS < scanChargeS
				? scanProgress(this.leg.scanHold, scanChargeS)
				: undefined;
		return {
			designation: {
				ageS: reading?.ageS,
				progress,
				refusal,
				// Only where it means something: a pirate's cell and a station's are
				// not this verb's, a refusal already names the actionable absence,
				// and a carrier with a reading is being read. So: fitted, scannable,
				// nothing running, nothing recorded.
				standoff:
					active &&
					!refusal &&
					scannable &&
					reading === null &&
					progress === undefined
						? standoff
						: null,
			},
			actor,
			reading,
		};
	}

	/**
	 * The Flight console's reading block (§6: the manifest does not fit the
	 * designation line, so the glass carries the minimum and this console the
	 * whole reading).
	 *
	 * **Both of F3's strings, because they answer different questions**: the
	 *  drawn name is the quarry a pilot remembers, the composed registry is the
	 *  where-it-belongs fact a drawn name loses.
	 *
	 * **It shows for any scannable carrier, scanned or not** — F8's `UNKNOWN` is
	 *  a reading, and a block that appears only after a scan teaches a pilot that
	 *  the console has nothing to say about a ship they have never looked at.
	 */
	private scanConsoleRow(scan: ScanFacts): ScanConsoleReadout | null {
		const { actor, reading } = scan;
		if (!actor) return null;
		return {
			name: this.drawnName(actor),
			registry: actor.callsign,
			standing: (reading?.standing ?? "unknown").toUpperCase(),
			// The manifest has no empty arm: an empty hold is an empty list, and
			// `MANIFEST` over nothing is the truth. `BALAST` would have been a
			// fourth spelling of absence beside `NOT READ` and `NEVER`, each with
			// its own meaning for the pilot to learn (sage #384 round 1).
			manifest: reading
				? reading.manifest
						.map((row) => `${row.good.toUpperCase()} ${row.tonnes}t`)
						.join(" · ")
				: "NOT READ",
			age: reading ? targetAgeLabel(reading.ageS) : "NEVER",
		};
	}

	/** The name the glass and the console give a carrier: F3's drawn name, at the
	 *  instance flying now. **One function because it is one question** — a seed
	 *  and an instance ordinal spelled out at two call sites is one refactor away
	 *  from the instrument and the console naming different ships. */
	private drawnName(actor: TrafficActor): string {
		return carrierName(
			this.trafficHomeRecord(actor).seed,
			actor.key,
			this.carrierCondition(actor.key).instanceOrdinal,
		);
	}

	/** This galaxy's saved legal status, the pair at its stamp. */
	private legalStatus() {
		return this.commerceWorld.galaxies[this.world.system.record.galaxy]
			.legalStatus;
	}

	/** The galaxy's legal row itself, for a reader that wants the row.
	 *
	 *  **The row, not a report.** `trafficReadout()` is the console's whole
	 *  Communications picture — every contact's manifest, every berth's refusal,
	 *  the hail store — and a caller walking a fight frame by frame to watch one
	 *  `updatedAt` stamp pays for all of it to read one field. Same data, no
	 *  report: the readout is built from this.
	 *
	 *  **`Readonly`, and that is the whole guard.** This is the live row and not a
	 *  copy — a copy every frame is the cost the method exists to remove. A caller
	 *  that wants to change it is asking for a write, and writes go through
	 *  `world-state.ts`, which is where the envelope's integrity is kept. */
	legalRow(): Readonly<ReturnType<Game["legalStatus"]>> {
		return this.legalStatus();
	}

	/** The player's standing now, from the galaxy's heat (H4, H7). */
	legalStanding() {
		return legalStandingAt(this.legalStatus(), this.world.gameTime);
	}

	/**
	 * Whether this station's berth refuses this pilot **by law** — it saw an
	 * offence (H5), or it is a shipyard and the pilot is Wanted (H7).
	 *
	 * Distinct from `DockingState.hostile`, which is §6's flip and has a cooldown.
	 * Feeding one into the other would give a legal refusal a timer it must not
	 * have, and a flip a reason it did not have. See `ClearanceRequest.refusedByLaw`
	 * for why the difference is load-bearing.
	 */
	/**
	 * The `CarrierKey` a station of this system is known by in the persistent
	 * world — its law, its markets, its docking record and its traffic all name
	 * the same carrier. The derivation is spelled out here and nowhere else:
	 * seven call sites used to write `carrierKey(record.index, localCarrierId)`
	 * themselves, and a derivation written seven times is seven answers to which
	 * carrier a station is.
	 */
	private stationKey(station: Station): CarrierKey {
		return carrierKey(this.world.system.record.index, station.localCarrierId);
	}

	/**
	 * Whether this station's berths admit nobody at all — the raider outpost's,
	 * until it has a market (node #491, `STATION_BERTHS_OPEN`). Read by the
	 * three protocol doors beside `refusedByLaw`, and outranking it: the law's
	 * verdict at a berth nobody may use is not spoken as hostility.
	 */
	private berthClosed(stationId: string): boolean {
		return !STATION_BERTHS_OPEN[stationOf(this.world.system, stationId).type];
	}

	private refusedByLaw(stationId: string): boolean {
		const station = stationOf(this.world.system, stationId);
		return dockingRefusedByLaw(
			this.legalStatus(),
			{
				key: this.stationKey(station),
				type: station.type,
			},
			this.world.gameTime,
		);
	}

	/**
	 * H6's lazy clear, run from the flight step.
	 *
	 * **Cheap by construction.** `settleIncident` hands back the same world when
	 * the list is empty — which is every frame of a lawful pilot's every session —
	 * so the copy and the dirty-mark happen only on the one frame a Wanted period
	 * finally decays out of. Nothing else reads the list below Wanted, so nothing
	 * waits on this: it is H6's bound on the list's size, not a behaviour.
	 */
	private settleIncidentLists() {
		const galaxy = this.world.system.record.galaxy;
		this.adoptWorld(
			settleIncident(this.commerceWorld, galaxy, this.world.gameTime),
		);
		// **The hail guard expires on the law's own reading, and not as a side
		// effect of the write above.** Those are different conditions:
		// `settleIncident` returns the *same* world whenever both lists are
		// already empty — which is the ordinary case of a pilot who grazed a
		// citizen, was hauled over the coals for it, and never filed a hearer or
		// a charge — and a guard keyed to the write would then outlive the
		// incident by the rest of the session, refusing that carrier's second hail
		// while the law had long since stopped caring. So this asks the same
		// question the law asks, on the same clock — **and asks it of every bucket,
		// not only the one this galaxy owns.** A guard left in a galaxy the pilot
		// jumped out of is not inert: come back to it later, when its heat has long
		// since decayed below Wanted and the law has stopped caring, and the carrier
		// they shot first still will not hail. Every galaxy is asked because the
		// map holds only galaxies where somebody has actually been shot at, so the
		// sweep is at most one `heatAt` per galaxy that has ever mattered.
		for (const guarded of this.hailed.keys())
			if (
				legalStandingAt(
					this.commerceWorld.galaxies[guarded].legalStatus,
					this.world.gameTime,
				) === "clean"
			)
				this.hailed.delete(guarded);
	}

	/** Build the review hulls. Where they go is settled on the first frame. */
	private buildFleetReview() {
		const group = new THREE.Group();
		group.name = "fleet-review";
		group.userData.displayOnly = true;
		for (const slot of fleetLayout()) {
			const hull = buildShipMesh(slot.id, slot.variant).root;
			hull.name = `fleet-${slot.id}-${slot.variant}`;
			group.add(hull);
			const contact: DisplayContact = {
				id: hull.name,
				name: HULL_VARIANTS[slot.id].find(
					(variant) => variant.id === slot.variant,
				)!.name,
				kind: "ship",
				shipType: slot.id,
				pos: v3(),
				velocity: v3(),
				radiusKm: HULL_REACH_KM[slot.id],
				color: 0x8cbedc,
				standing: null,
				scannerClass: "unknown",
			};
			this.fleet.push({ mesh: hull, slot, contact });
			this.registerContact(contact);
		}
		this.nearScene.add(group);
	}

	/** The physical cockpit: the authored courier cabin and its live instruments. */
	private buildCockpit(cabinId: CabinId = this.cabinToDraw()) {
		this.cabinId = cabinId;
		this.minerFaces = [];
		this.drillCamera?.dispose();
		this.drillCamera = null;
		this.cockpit = {} as CockpitHardware;
		// #792's authored cabin replaces the procedural one. `cockpit-model.ts`
		// owns its placement — the pilot eye at the origin, at `CABIN_SCALE`
		// times life size — and where each screen is; what is mounted on the
		// screens is still this class's, so the instruments keep their names.
		const cabin = buildAuthoredCabin(cabinId);
		this.cabinPlanetshine =
			cabinId === "courier" ? new CabinPlanetshine() : null;
		this.cabinPlanetshine?.bind(cabin.root);
		if (this.mfd)
			this.cabinPlanetshine?.bind(this.mfd.dashboard.mesh, isDeckFinish);
		const cockpit = new THREE.Group();
		cockpit.name = "cockpit";
		const seat = new THREE.Group();
		seat.name = "cockpit-seat";
		cockpit.add(seat);
		this.cockpitSeat = seat;
		if (cabinId === "courier") {
			cockpit.add(cabin.root);
			this.showCanopy = (active) => {
				cabin.root.visible = !active;
				seat.visible = !active;
			};
		} else {
			this.showCanopy = undefined;
			seat.add(cabin.root);
		}
		// The spike's under-console lamps, carried from model metres into the
		// cabin's frame the way a world lamp is (`cabinLight`). Parented to the
		// cockpit, so they light the cabin alone as the ship turns.
		const gated: THREE.PointLight[] = [];
		for (const lamp of cabinConsoleLamps(cabinId)) {
			// The composed carry — gain then carry, in one reachable function:
			// see `COCKPIT_MODEL_LAMP_GAIN`.
			const carried = carriedConsoleLamp(lamp);
			const light = new THREE.PointLight(
				lamp.color,
				carried.intensity,
				carried.distanceKm,
				carried.decay,
			);
			light.name = lamp.name;
			// Placed in model space, so it pitches and scales with the model;
			// a point light's range and intensity ignore its parent's scale,
			// which is why they were carried above.
			const [x, y, z] = lamp.positionM;
			light.position.set(x, y, z);
			cabin.modelSpace.add(light);
			if (lamp.gated) gated.push(light);
		}
		// The frame lamps on the perimeter supports the authored cabin presents to
		// the pilot (#887). What is added here is the cast — the fitting the cabin
		// already carries under its window sill is left alone — so there is nothing
		// ungated to see at low quality, and the casts go through the same gate as the
		// console's so they respond when the setting moves mid-flight.
		for (const lamp of cabinId === "miner" ? [] : buildPerimeterLamps()) {
			cabin.modelSpace.add(lamp);
			const light = lamp.children.find((o) => o instanceof THREE.PointLight);
			if (light instanceof THREE.PointLight) gated.push(light);
		}
		// **Gated** (#651): `cockpit-surface.ts` decides which side of `quality`
		// these are on. A point light costs every lit cabin fragment, so low
		// keeps the cool fill alone, as the procedural cabin did.
		registerKeyLight(...gated);
		const inset = cockpitMaterial("inset");
		const faceScreens: readonly string[] =
			cabinId === "miner" ? MINER_FACE_SCREENS : [];
		const textScreens = Object.fromEntries(
			Object.entries(cabin.screens).filter(
				([name]) => !faceScreens.includes(name),
			),
		);
		const routes = routeCockpitSources(textScreens, [
			"radar",
			"flight",
			"target",
			"fallback",
		]);
		const routeFrame = (name: string) => {
			const route = routes.get(name);
			if (!route) throw new Error(`Missing cockpit source route: ${name}`);
			return route.frame;
		};
		this.cockpit.text = new CockpitReadouts(
			seat,
			textScreens,
			routeFrame("fallback"),
			new Set(faceScreens),
		);
		const scannerFrame = routeFrame("radar");
		const scannerMount = screenMount(scannerFrame);
		scannerMount.name = "scanner-hardware-mount";
		scannerMount.scale.setScalar(scannerFrame.widthKm / SCANNER_FACE_KM[0]);
		seat.add(scannerMount);
		this.buildScannerAssembly(scannerMount, inset, {
			radar: scannerFrame,
			flight: routeFrame("flight"),
			target: routeFrame("target"),
		});
		this.buildHologramSystem(
			scannerMount,
			scannerFrame.widthKm / scannerFrame.heightKm,
		);
		if (cabinId === "miner") this.buildMinerFaces(cabin.screens, seat);
		if (cabinId === "miner")
			this.drillCamera = DrillCameraScreen.build(cabin.screens, seat);
		this.cockpit.mesh = cockpit;
		// #201: the walk marks every standard material for the occlusion
		// passes; the screens and labels are `MeshBasicMaterial` and fall out.
		this.recordOcclusion("cockpit", markOcclusion(cockpit));
		// Into its own scene (#651), and `cabin-pass.ts` has why. The tunnel
		// lines are not the cabin's and stay in the near layer.
		this.cabinScene.add(cockpit);
		this.nearScene.add(this.tunnelLines.root);
	}

	private cabinToDraw(): CabinId {
		const wanted = cabinForHull(this.flownHull);
		return cockpitModelReady(wanted) ? wanted : "courier";
	}

	/** Replace the drawn cabin when the flown hull or a finished load asks for another, https://github.com/jcfischer/seelite/issues/1198 */
	private syncCabin(): void {
		const next = this.cabinToDraw();
		if (next === this.cabinId) return;
		this.replaceCabin(next);
	}

	private replaceCabin(next: CabinId): void {
		const old = this.cockpit.mesh;
		old.removeFromParent();
		releaseAuthoredCabin(old);
		this.minerSeat = "pilot";
		this.buildCockpit(next);
	}

	private recordOcclusion(
		name: string,
		marked: ReturnType<typeof markOcclusion>,
	) {
		const at = this.markedOcclusion.findIndex(([n]) => n === name);
		const record: (typeof this.markedOcclusion)[number] = [name, marked];
		if (at >= 0) this.markedOcclusion[at] = record;
		else this.markedOcclusion.push(record);
	}

	/** What each occlusion walk marked, kept for `probe-occlusion.mjs` to read
	 *  off the page. A walk that matched nothing renders a perfect frame with
	 *  the feature silently missing, so the count is the only evidence there
	 *  is that the rule found anything (#201). */
	readonly markedOcclusion: [
		string,
		{ participating: number; excluded: number },
	][] = [];

	/** Build the scanner face, the two readout faces and the throttle hardware. */
	private buildScannerAssembly(
		scannerMount: THREE.Group,
		inset: THREE.MeshStandardMaterial,
		frames: { radar: ScreenFrame; flight: ScreenFrame; target: ScreenFrame },
	) {
		const scannerFace = cockpitCanvasFace({
			frame: frames.radar,
			name: "scanner",
			width: 800,
			height: Math.max(
				1,
				Math.round((800 * frames.radar.heightKm) / frames.radar.widthKm),
			),
		});
		this.cockpit.scannerCtx = scannerFace.ctx;
		this.cockpit.scannerTexture = scannerFace.texture;
		this.paintScannerBackground();
		this.cockpit.text.root.add(scannerFace.mount);
		const makeInstrument = (
			name: string,
			frame: ScreenFrame,
			mountName: string,
		) => {
			const { ctx, texture, mount } = cockpitCanvasFace({
				frame,
				name,
				width: 512,
				height: Math.max(1, Math.round((512 * frame.heightKm) / frame.widthKm)),
			});
			mount.name = mountName;
			this.cockpit.text.root.add(mount);
			return { ctx, texture, primaryText: "", secondaryText: new TextRaster() };
		};
		this.cockpit.flightInstrument = makeInstrument(
			"flight-instrument",
			frames.flight,
			"flight-mount",
		);
		this.cockpit.targetInstrument = makeInstrument(
			"target-instrument",
			frames.target,
			"target-mount",
		);
		const throttleTrack = new THREE.Mesh(
			cockpitForm(0.0022, 0.0014, 0.014),
			inset,
		);
		throttleTrack.name = "throttle-track";
		throttleTrack.position.set(-0.0168, 0.0008, 0);
		scannerMount.add(throttleTrack);
		this.cockpit.throttleFillMaterial = new THREE.MeshStandardMaterial({
			color: 0x9b5a20,
			emissive: 0x4a1905,
			emissiveIntensity: COCKPIT_EMISSIVE_INTENSITIES.throttleIdle,
		});
		this.cockpit.throttleFill = new THREE.Mesh(
			new THREE.BoxGeometry(0.0011, 0.0017, 0.012),
			this.cockpit.throttleFillMaterial,
		);
		this.cockpit.throttleFill.name = "throttle-fill";
		this.cockpit.throttleFill.position.set(-0.0168, 0.0018, 0.006);
		scannerMount.add(this.cockpit.throttleFill);
	}

	/** Create the static radar geometry and the reusable live-contact pool. */
	private buildHologramSystem(scannerMount: THREE.Group, aspect: number) {
		const root = new THREE.Group();
		root.name = "scanner-hologram";
		root.scale.z = SCANNER_FACE_KM[0] / SCANNER_FACE_KM[1] / aspect;
		root.position.y = 0.0013;
		scannerMount.add(root);
		const hologramMaterial = new THREE.LineBasicMaterial({
			color: 0xf1ab38,
			transparent: true,
			opacity: 0.7,
			blending: THREE.AdditiveBlending,
			depthWrite: false,
		});
		const hologramOptions = {
			transparent: true,
			blending: THREE.AdditiveBlending,
			depthTest: false,
			depthWrite: false,
		};
		const lineHologram = (color: number, opacity: number) =>
			new THREE.LineBasicMaterial({ color, opacity, ...hologramOptions });
		const mastHologram = (color: number, opacity: number) =>
			new THREE.MeshBasicMaterial({ color, opacity, ...hologramOptions });
		const contactMaterial = lineHologram(0x74d9ff, 0.85);
		const targetMaterial = lineHologram(0xffd26b, 1);
		const contactMastMaterial = mastHologram(0x74d9ff, 0.78);
		const targetMastMaterial = mastHologram(0xffd26b, 0.92);
		const mastGeometry = new THREE.CylinderGeometry(1, 1, 1, 6);
		const diamondGeometry = new THREE.BufferGeometry().setFromPoints([
			new THREE.Vector3(-1, 0, 0),
			new THREE.Vector3(0, 0, -0.5),
			new THREE.Vector3(1, 0, 0),
			new THREE.Vector3(0, 0, 0.5),
			new THREE.Vector3(-1, 0, 0),
		]);
		for (let ring = 1; ring <= 5; ring++) {
			const points: THREE.Vector3[] = [];
			const fraction = ring / 5;
			for (let step = 0; step < 33; step++) {
				const angle = (step / 32) * Math.PI * 2;
				points.push(
					new THREE.Vector3(
						Math.cos(angle) * 0.0105 * fraction,
						0,
						Math.sin(angle) * 0.0052 * fraction,
					),
				);
			}
			const rangeRing = new THREE.LineLoop(
				new THREE.BufferGeometry().setFromPoints(points),
				hologramMaterial,
			);
			rangeRing.name = "scanner-range-ring";
			root.add(rangeRing);
		}
		const referenceLine = new THREE.Line(
			new THREE.BufferGeometry().setFromPoints([
				new THREE.Vector3(0, 0, -0.0052),
				new THREE.Vector3(0, 0, 0.0052),
			]),
			hologramMaterial,
		);
		referenceLine.name = "scanner-reference-line";
		root.add(referenceLine);
		const contactGlyphs = new THREE.Group();
		contactGlyphs.name = "scanner-contact-glyphs";
		root.add(contactGlyphs);
		this.cockpit.hologram = {
			root,
			contactGlyphs,
			mastGeometry,
			diamondGeometry,
			glyphPool: [],
			contactMaterial,
			targetMaterial,
			contactMastMaterial,
			targetMastMaterial,
		};
	}

	/** Paint the scanner's unchanging dark surface once, before the first draw. */
	private paintScannerBackground() {
		const ctx = this.cockpit.scannerCtx;
		const w = ctx.canvas.width;
		const h = ctx.canvas.height;
		ctx.fillStyle = "#010506";
		ctx.fillRect(0, 0, w, h);
		const shade = ctx.createRadialGradient(
			w / 2,
			h / 2,
			0,
			w / 2,
			h / 2,
			w / 2,
		);
		shade.addColorStop(0, "rgba(30, 59, 48, .16)");
		shade.addColorStop(1, "rgba(0, 0, 0, 0)");
		ctx.fillStyle = shade;
		ctx.fillRect(0, 0, w, h);
		this.cockpit.scannerTexture.needsUpdate = true;
	}

	cockpitSeat: THREE.Group | null = null;
	cabinId: CabinId = "courier";
	minerSeat: BridgeSeat = "pilot";

	setMinerSeat(seat: BridgeSeat) {
		this.minerSeat = seat;
		if (this.cockpitSeat)
			this.cockpitSeat.position.x =
				seat === "miner" ? -MINER_SEAT_OFFSET_M * COCKPIT_MODEL_KM_PER_M : 0;
	}

	minerFaces: {
		name: MinerFaceScreen;
		ctx: CanvasRenderingContext2D;
		texture: THREE.CanvasTexture;
		key: string;
	}[] = [];
	minerFaceReadings: ReturnType<typeof minerFaceRows> | null = null;
	private minerFacesPaintedAt = -Infinity;
	drillCameraEnabled = true;
	private drillCamera: DrillCameraScreen | null = null;
	private buildMinerFaces(
		frames: Record<string, ScreenFrame>,
		seat: THREE.Group,
	) {
		for (const name of MINER_FACE_SCREENS) {
			const frame = frames[name];
			if (!frame) continue;
			const aspect = name === "stance" ? frame.widthKm / frame.heightKm : 1.5;
			const fit = containedFace(frame, aspect);
			const canvas = document.createElement("canvas");
			canvas.height = name === "stance" ? 540 : 320;
			canvas.width = Math.round(canvas.height * aspect);
			const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
			const texture = new THREE.CanvasTexture(canvas);
			texture.colorSpace = THREE.SRGBColorSpace;
			const face = new THREE.Mesh(
				new THREE.PlaneGeometry(fit.widthKm, fit.heightKm),
				new THREE.MeshBasicMaterial({
					map: texture,
					polygonOffset: true,
					polygonOffsetFactor: -1,
					polygonOffsetUnits: -1,
				}),
			);
			face.name = `miner-${name}-face`;
			face.rotation.x = -Math.PI / 2;
			face.position.y = frame.widthKm * 0.01;
			const mount = screenMount(frame);
			mount.name = `miner-${name}-mount`;
			mount.add(face);
			seat.add(mount);
			this.minerFaces.push({ name, ctx, texture, key: "" });
		}
	}

	private drillCameraFrame() {
		return {
			view: this.view,
			cabin: this.cabinId,
			quality: this.settings.value.quality,
			extension: this.drill.extension,
			enabled: this.drillCameraEnabled,
			cockpit: this.cockpit.mesh,
			camera: this.cabinCamera,
		};
	}

	private updateDrillCamera() {
		this.drillCamera?.update({
			...this.drillCameraFrame(),
			cutter: HULL_SPECS[this.flownHull].cutter,
			renderer: this.renderer,
			scene: this.nearScene,
			ship: this.shipMesh,
			nose: () => this.nose(),
			up: () => this.shipUp(),
		});
	}

	drillCameraReport() {
		return (
			this.drillCamera?.report({
				...this.drillCameraFrame(),
				fov: this.cabinCamera.fov,
			}) ?? null
		);
	}

	private minerFaceState(): MinerFaceState {
		const c = this.condition;
		const hold = this.minedHold();
		const d = this.drill;
		const survey = this.surveyState();
		return {
			surveyDesignation: survey.designation || null,
			minedT: this.minedT,
			holdLabel: oreCapacityLabel(this.flownHull),
			holdUsedT: hold.usedT,
			holdCapacityT: hold.capacityT,
			fireGroup: this.armedFireGroup.label(this.fireGroups),
			heatPercent: Math.round((c.heat / HEAT_LOCK) * 100),
			energyPercent: Math.round((c.energy / Math.max(1, c.energyMax)) * 100),
			drill: {
				fine: d.fine,
				block: d.contact ? d.contact.block : "STOWED",
				gapM: d.contact?.gapKm == null ? null : d.contact.gapKm * 1000,
				anchored: d.held !== null,
				anchorWhy: d.anchorWhy,
				feetOnRock: d.feet.filter((f) => f.onRock).length,
			},
		};
	}

	private paintStanceFigure(ctx: CanvasRenderingContext2D) {
		const { width: w, height: h } = ctx.canvas;
		const cyan = "#5fe3ff";
		const x = w / 2;
		ctx.strokeStyle = cyan;
		ctx.lineWidth = 5;
		ctx.strokeRect(x - 30, h * 0.2, 60, h * 0.61);
		ctx.lineWidth = 3;
		for (const y of [0.28, 0.44, 0.61])
			ctx.strokeRect(x - 50, h * y, 100, h * 0.11);
		const reach = Math.min(w * 0.33, 130);
		[
			[-25, 0.26, -reach, 0.17],
			[25, 0.26, reach, 0.17],
			[-25, 0.35, -reach - 10, 0.43],
			[25, 0.35, reach + 10, 0.43],
		].forEach(([x0, y0, x1, y1], i) => {
			const gripped = this.drill.feet[i]?.onRock === true;
			ctx.strokeStyle = cyan;
			ctx.lineWidth = 5;
			ctx.beginPath();
			ctx.moveTo(x + x0, h * y0);
			ctx.lineTo(x + x1, h * y1);
			ctx.stroke();
			ctx.fillStyle = gripped ? "#6dff9a" : "#2c4650";
			ctx.beginPath();
			ctx.arc(x + x1, h * y1, 12, 0, Math.PI * 2);
			ctx.fill();
		});
	}

	private paintMinerFaces() {
		if (!this.minerFaces.length) return;
		const now = performance.now();
		const refreshAll = now - this.minerFacesPaintedAt >= 200;
		if (refreshAll) this.minerFacesPaintedAt = now;
		const rows = minerFaceRows(this.minerFaceState());
		this.minerFaceReadings = rows;
		const feet = this.drill.feet.map((f) => f.onRock);
		for (const face of this.minerFaces) {
			if (!refreshAll && face.name !== "drill") continue;
			const key = JSON.stringify([
				rows[face.name],
				face.name === "stance" && feet,
			]);
			if (key === face.key) continue;
			face.key = key;
			const { ctx } = face;
			const { width: w, height: h } = ctx.canvas;
			ctx.fillStyle = "#02080b";
			ctx.fillRect(0, 0, w, h);
			ctx.strokeStyle = "#5fe3ff";
			ctx.lineWidth = 4;
			ctx.strokeRect(10, 10, w - 20, h - 20);
			ctx.textAlign = "center";
			ctx.fillStyle = "#d8f6ff";
			ctx.font = "34px Menlo, monospace";
			ctx.fillText(MINER_FACE_TITLES[face.name], w / 2, 62);
			if (face.name === "stance") {
				this.paintStanceFigure(ctx);
				ctx.font = "28px Menlo, monospace";
				for (const [text, colour] of rows.stance) {
					ctx.fillStyle = colour;
					ctx.fillText(text, w / 2, h - 34, w - 40);
				}
			} else {
				const compact = rows[face.name].length > 3;
				ctx.font = `${compact ? 32 : 40}px Menlo, monospace`;
				rows[face.name].forEach(([text, colour], i) => {
					ctx.fillStyle = colour;
					ctx.fillText(
						text,
						w / 2,
						compact ? 112 + i * 42 : 140 + i * 62,
						w - 40,
					);
				});
			}
			face.texture.needsUpdate = true;
		}
	}

	private updateHologramContacts(contacts: readonly ScannerContact[]) {
		const hologram = this.cockpit.hologram;
		for (const glyph of hologram.glyphPool)
			glyph.mast.visible = glyph.diamond.visible = false;
		for (const [index, contact] of contacts.entries()) {
			const x = ((contact.baseXPercent - 50) / 42) * 0.0105;
			const z = ((contact.baseYPercent - 50) / 31) * 0.0052;
			const height =
				0.0009 +
				Math.min(0.0036, (Math.abs(contact.tipOffsetPx) / 54) * 0.0036);
			const signedHeight = Math.sign(contact.tipOffsetPx) * height;
			let glyph = hologram.glyphPool[index];
			if (!glyph) {
				const mast = new THREE.Mesh(
					hologram.mastGeometry,
					hologram.contactMastMaterial,
				);
				const diamond = new THREE.LineLoop(
					hologram.diamondGeometry,
					hologram.contactMaterial,
				);
				glyph = { mast, diamond };
				hologram.glyphPool.push(glyph);
				hologram.contactGlyphs.add(mast, diamond);
			}
			const { mast, diamond } = glyph;
			const mastName = `scanner-contact-mast-${contact.id}`;
			if (mast.name !== mastName) mast.name = mastName;
			mast.position.set(x, signedHeight / 2, z);
			mast.scale.set(
				contact.selected ? 0.00009 : 0.00007,
				height,
				contact.selected ? 0.00009 : 0.00007,
			);
			mast.material = contact.selected
				? hologram.targetMastMaterial
				: hologram.contactMastMaterial;
			mast.visible = true;
			const r = contact.selected ? 0.00065 : 0.0004;
			const diamondName = `scanner-contact-diamond-${contact.id}`;
			if (diamond.name !== diamondName) diamond.name = diamondName;
			diamond.position.set(x, signedHeight, z);
			diamond.scale.set(r, 1, r);
			diamond.material = contact.selected
				? hologram.targetMaterial
				: hologram.contactMaterial;
			diamond.visible = true;
		}
	}

	/** Refresh the shared target estimate at the resolution either HUD can show. */
	private updateEtaEstimate() {
		if (this.world.gameTime - this.etaAt < ETA_INTERVAL_S) return;
		this.etaCache = this.timeToTarget();
		this.etaAt = this.world.gameTime;
	}

	private displayTargetKm(target: Body | null, centreKm: number): number {
		return target?.kind === "rock"
			? (this.rockRef(target.id)?.distKm ?? centreKm)
			: centreKm;
	}

	private updateInstruments(
		target: Body | null,
		targetKm: number,
		velocity: ReturnType<Game["velocityReadout"]>,
	) {
		const speed = velocity.speed;
		const scan = this.scanReadout(target);
		// **F3's two strings, split by where they are read.** The glass carries
		// the drawn name — `Kestrel TR-03` is a registration number, and the
		// whole reason §1 draws a name is so a bounty target is a ship a pilot can
		// remember — while the composed registry stays on the console, which is
		// where *where it belongs* is read. Everything else on the glass keeps the
		// name it always had.
		const drawn =
			scan.actor === undefined
				? (target?.name ?? "")
				: this.drawnName(scan.actor);
		const instrumentKm = this.displayTargetKm(target, targetKm);
		const targetText = target
			? `${drawn}  ${range(instrumentKm)}`
			: "NO TARGET";
		const eta = this.etaCache === null ? "CALC" : duration(this.etaCache);
		// REL rides this instrument and not only the left console, which is
		// hidden unless the pilot turns their head (`hud-and-scanner.md` §3).
		// **It does add repaints**: it moves with the ship's *or* the target's
		// velocity, so a canister slowing to rest changes it while `speed`
		// stands still. `targetSecondary` is in the key below, which is what
		// keeps the canvas honest — the note under that key is about a figure
		// no painted pixel depended on, which is not this one.
		const targetSecondary = `ETA ${eta}${relativeLabel(
			this.targetRelativeKms(),
			"  ",
		)}`;
		const designation =
			target?.kind === "rock"
				? this.surveyDesignation(target.id)
				: targetDesignation(target, scan.designation);
		// `chargeAu` is **not** in this key any more: the target instrument stopped
		// printing it when §5's strip took it, and a key holding a value no
		// painted pixel depends on repaints two canvas textures on the frame the
		// drive regenerates a hundredth of an AU — about once a second, forever.
		const key = `${speed}|${velocity.context}|${targetText}|${designation}|${targetSecondary}|${this.leg.throttle}|${this.assist}`;
		if (key === this.cockpit.instrumentKey) return;
		this.cockpit.instrumentKey = key;

		paintCockpitInstrument(
			this.cockpit.flightInstrument,
			velocity.title,
			speed,
			velocity.context,
			"#75d7ff",
		);
		paintCockpitInstrument(
			this.cockpit.targetInstrument,
			"TARGET",
			targetText,
			// **Charge is gone from here.** It is a second consumable with its own
			// regeneration (#10) and §5 puts it on the floor; riding the *target*
			// instrument made it read as a property of the thing being flown to.
			targetSecondary,
			"#ffd17a",
			designation,
		);
		this.cockpit.flightInstrument.texture.needsUpdate = true;
		this.cockpit.targetInstrument.texture.needsUpdate = true;
		this.poseThrottleFill();
	}

	/**
	 * The throttle fill for `this.throttle`. The mesh is built full, so a cabin
	 * no instrument update has reached — the postcard viewer's (#406), which
	 * runs no loop — draws a full bright bar until this is called.
	 */
	private poseThrottleFill() {
		// The low end is nearest/lower on the sloped deck. Keep it anchored there
		// and extend toward the windscreen as throttle rises; the old fill started
		// at the top and slid down, the inverse of a physical throttle cue.
		this.cockpit.throttleFill.scale.z = Math.max(0.08, this.leg.throttle);
		this.cockpit.throttleFill.position.z = (1 - this.leg.throttle) * 0.006;
		this.cockpit.throttleFillMaterial.emissiveIntensity =
			COCKPIT_EMISSIVE_INTENSITIES.throttleIdle +
			this.leg.throttle *
				(COCKPIT_EMISSIVE_INTENSITIES.throttleFull -
					COCKPIT_EMISSIVE_INTENSITIES.throttleIdle);
	}

	/**
	 * Where the pad's discrete controls are pointed this frame (#283).
	 *
	 * Read off the game's own state rather than off a flag the pad sets, which
	 * is what keeps seekolous's rule intact: nothing records which device is in
	 * charge, so the mouse can act on the same panel in the same frame.
	 *
	 * `modal` is the settings screen. `console` is a head turned to a side
	 * console, or the station console on the forward wall while docked, and it
	 * **suspends the pad's sticks and triggers, and the mouse** — a console
	 * claims six discrete controls and every other button still reaches the
	 * ship, so "suspends the pad" was four times wider than the code, and the
	 * entry point for the context reader is the worst place to overstate it.
	 * The keyboard keeps flying, which is the principal's ruling rather than an
	 * omission; the reason is at the pointer gate — see
	 * `pad-bindings.ts`'s header for the
	 * principal's reversal and why the footer it cites is a claim about the
	 * world rather than about the controls. `instrument` is the `?perf` overlay,
	 * which claims a console's buttons and keeps the sticks.
	 */
	/**
	 * The context, as read once at the top of this frame.
	 *
	 * Cached rather than recomputed: `readPadContext` asks the DOM which panel
	 * is drawn, and `step` and `hasControlInput` both want the answer on every
	 * frame. Three `querySelector` calls a frame on the flight path is the sort
	 * of thing that only shows up in a profile, and the answer cannot change
	 * between them — nothing inside one step mounts a panel.
	 *
	 * A probe that cancels the frame loop and steps the world by hand never
	 * polls, so this stays at whatever it last said — `"flight"` if nothing ever
	 * polled.
	 *
	 * **That used to be harmless and no longer is.** The argument was that with
	 * no poll there is no `padFrame` either, so every pad term downstream is
	 * zero and the context decides nothing. Since the reversal it also decides
	 * whether a *pointer* delta reaches the ship, and the mouse has no
	 * `padFrame` to be absent. A stale value therefore means a probe stepping by
	 * hand flies with whatever suspension state the last poll left.
	 *
	 * **And `"flight"` is the fail-*open* direction, not the safe one.** An
	 * earlier version of this paragraph called it safe and added that "every
	 * probe here drives the frame loop", which is false —
	 * `probe-docking-traffic` and `probe-traffic-mouth` both cancel the loop and
	 * step by hand. So the fallback below reads the DOM afresh while no poll has
	 * ever happened, which is the case that can be answered exactly; a loop
	 * cancelled *after* polling keeps the last answer, and that is stated rather
	 * than dressed up. Sage found both the stale claim and the inversion.
	 */
	private padContextThisFrame: PadContext = "flight";
	/**
	 * Last frame's analog reading, for the capture modal's edge.
	 *
	 * Only `capturedTrigger` reads it, and only while the modal is up — but it
	 * is written every frame, because the frame that *matters* is the one
	 * before the modal opened and nothing knows that in advance.
	 *
	 * **The frame itself, and a copy of it was the wrong fix.** The modal was
	 * offered the same stick on every one of forty frames, and this field was
	 * briefly a per-frame copy of the numbers on the theory that the frame had
	 * changed under it. It had not: `readPad` freezes every frame it returns,
	 * axes included. The mutation that would have proved the copy load-bearing
	 * — putting the frame back — turned nothing red, and that is what found
	 * the real cause, which is one line below. The copy cost three
	 * allocations a frame, one of them seventeen fields wide, for the whole
	 * session (sage rounds 1, 3 and 4 on #497).
	 */
	private padAnalogPrevious: PadAnalog | null = null;
	// The drawn console beside it, for the same reason and with the same caveat: the
	// pointer's rule wants this fact whether or not it owns the pad, and asking twice
	// a frame would make a rendered-DOM read a per-frame cost twice.
	private consoleDrawnThisFrame = false;

	private padContext(): PadContext {
		// Before the first poll there is no cached answer, so read the truth
		// rather than the initial value — that is the one staleness case which
		// can be settled exactly, and post-reversal the default decides whether a
		// pointer delta reaches the ship.
		return this.padFrame === null
			? this.readPadContext()
			: this.padContextThisFrame;
	}

	/**
	 * Whether a console is **drawn** — which is not the same question as which
	 * context owns the pad, and the difference is the whole of #371's instrument
	 * case: `readPadContext` answers `instrument` before it ever asks this.
	 *
	 * `hasFocusScope` reads the rendered DOM, so this cannot claim a console the
	 * player is not looking at. One owner for both callers: the context below, and
	 * `pointerLockMove`'s answer about the pointer.
	 */
	private consoleIsDrawn() {
		return (
			this.view === "cockpit" &&
			(this.liveCockpit.hasFocusScope() || !!this.mfd?.headsDown)
		);
	}

	private readPadContext(consoleDrawn = this.consoleIsDrawn()): PadContext {
		// **First, and above `modal`** (#369 D9). The rebind modal is drawn over
		// everything and is the one surface that must not answer `modal`: a
		// modal panel claims six buttons as a cursor, and this one claims all
		// seventeen as candidates. Asked second, a capture opened from a tab
		// with the settings screen behind it would have walked that screen's
		// rows with the d-pad instead of recording them.
		if (this.captureModal?.isOpen()) return "capture";
		// The Postcard screen (#406) is a modal like the other two: the pointer
		// comes back through `reconcilePointerLock` rather than through a
		// release of the panel's own, and the sticks stop flying the ship.
		if (
			this.commanderOverlay?.isOpen() ||
			this.settingsPanel?.isOpen() ||
			this.postcardPanel?.isOpen()
		)
			return "modal";
		// The instrument takes what a side console takes — six controls — and
		// **not the sticks**: it is an overlay on a running game, and a mode that
		// stopped the ship would be measuring a different frame from the one it
		// is there to measure. That is why it has its own context rather than
		// sharing the console's, which since the principal's reversal suspends
		// flight input.
		if (this.perfPanel?.isFocused()) return "instrument";
		// A console is whichever surface is actually drawn, which is not only a
		// turned head: docked with the head forward, the station console is on
		// the forward wall and is the only thing on it. `hasFocusScope` reads
		// the rendered DOM, so this cannot claim a console the player is not
		// looking at.
		return consoleDrawn ? "console" : "flight";
	}

	/**
	 * Whether the pointer belongs to the glass right now.
	 *
	 * `document.pointerLockElement` is the only answer to that, so nothing here
	 * keeps a shadow copy of it. Three callers ask, and all three ask it the same
	 * way from one place: which element holds the lock is a question about the
	 * browser's state, and a comparison written out at each call site is one more
	 * place to be wrong about which element the glass is.
	 */
	private canvasHoldsLock() {
		return document.pointerLockElement === this.renderer.domElement;
	}

	/**
	 * Hand the pointer back whenever the drawn surface stops being one the mouse
	 * flies (#371) — the frame's door onto `pointerLockMove`, which owns why.
	 *
	 * It reads the two answers `pollPad` took a moment earlier of the rendered DOM —
	 * the context and the drawn console — so this costs no query of its own and
	 * covers every surface that has or gets a console rather than the four call sites
	 * that draw one.
	 *
	 * **The Commander's overlay keeps its own release beside it, and that is not the
	 * third copy this repo fights**: one rule, and this is the only place it is
	 * written. The overlay's line is the same answer taken a different moment,
	 * because that screen opens on a keystroke and does not wait for a frame — and a
	 * probe is allowed to cancel the frame loop, on which path nothing here runs.
	 * `tests/pad-bindings.test.ts` pins both release sites by name, so a third has to
	 * be said out loud to land.
	 */
	private reconcilePointerLock() {
		// #535: the opening's SKIP is a control on the screen, and the mouse is
		// always available (the principal's premise, #370): the pointer is free
		// while it runs. The same door, not a second one.
		const openingHolds =
			(this.openingActive || this.deathSequence !== null) &&
			this.canvasHoldsLock();
		if (
			openingHolds ||
			pointerLockMove(
				this.padContextThisFrame,
				this.consoleDrawnThisFrame,
				this.canvasHoldsLock(),
			) === "release"
		)
			document.exitPointerLock();
	}

	/**
	 * The settings screen, once it has been mounted.
	 *
	 * Held so the pad can drive the cursor the screen already has. The screen
	 * keeps owning the keyboard — it takes `keydown` in the capture phase — and
	 * nothing here changes that; this is a second way in, not a replacement.
	 */
	settingsPanel: SettingsPanelHandle | null = null;

	/** The Postcard screen (#406), once it has been mounted. */
	postcardPanel: PostcardPanelHandle | null = null;

	/**
	 * The rebind modal (#369 D9), when the `Controls` tab has opened one.
	 *
	 * Held on the game because `padContextThisFrame` has to answer `capture`
	 * while it is up — that is what suspends the sticks and the trigger — and
	 * because every input this frame is offered to it rather than to the ship.
	 */
	captureModal: CaptureModalHandle | null = null;

	/**
	 * The frame instrument, when `?perf` mounted one.
	 *
	 * `null` for every player: the panel is behind a query gate and nothing in
	 * the default route constructs it. Held so d-pad down can hand it the pad.
	 */
	perfPanel: PerfPanelHandle | null = null;

	/**
	 * Act on a panel's share of the pad.
	 *
	 * Split from `pollPad` because the two answer different questions: that one
	 * decides *where the pad is pointed*, this one does what was asked once the
	 * answer is known.
	 */
	private applyPanelIntents(intents: PadIntents, context: PadContext) {
		if (context === "modal") {
			// The Commander overlay first: at boot it is the only thing on the
			// glass, and settings does not open over it.
			const overlay = this.commanderOverlay;
			if (overlay?.isOpen()) {
				if (intents.back) return overlay.back();
				if (intents.focusDelta !== 0) overlay.moveCursor(intents.focusDelta);
				if (intents.valueDelta !== 0) overlay.stepValue(intents.valueDelta);
				if (intents.activate) overlay.activate();
				return;
			}
			const panel = this.settingsPanel;
			if (!panel) return;
			if (intents.back) return panel.close();
			if (intents.focusDelta !== 0) panel.moveCursor(intents.focusDelta);
			if (intents.valueDelta !== 0) panel.stepValue(intents.valueDelta);
			if (intents.tabDelta !== 0) panel.moveTab(intents.tabDelta);
			// Cross advances the focused row, which is what clicking it does on
			// that screen. The branch ignored `activate` entirely, so the one
			// button a pad player reaches for first did nothing. Sage, round 5.
			if (intents.activate) panel.stepValue(1);
			return;
		}
		// The instrument first: while it holds the pad it holds all six of the
		// controls a console would, so a live-cockpit panel behind it must not
		// also read them.
		const perf = this.perfPanel;
		if (perf?.isFocused()) {
			// **Circle, and not d-pad down again.** While the instrument holds the
			// pad, down walks its rows, so `instrument` is never asked for from in
			// here and a branch reading it was unreachable —
			// `probe-pad-instrument.mjs` found that, not review. The context is
			// its own since the reversal, rather than the console's this comment
			// used to name: a console suspends flight input and the instrument
			// must not.
			if (intents.back) return perf.setFocused(false);
			if (intents.focusDelta !== 0) perf.moveCursor(intents.focusDelta);
			if (intents.activate) perf.activate();
			this.runPadPresses(intents.buttons, context);
			return;
		}
		// A console. It takes six discrete controls **and** suspends flight
		// input; `pad-bindings.ts`'s header owns why, and this comment asserted
		// the opposite for a round after the reversal landed.
		if (intents.back) {
			// Circle is the way out. It is also what frees Cross to activate a
			// row rather than launch — and nothing is lost, because LAUNCH is a
			// button *on* the right console and Cross still presses it.
			this.setHeadLook("forward");
			return;
		}
		if (intents.focusDelta !== 0) this.stepConsoleFocus(intents.focusDelta);
		if (intents.tabDelta !== 0) this.stepMfd(intents.tabDelta);
		// The console acts on its own rows and refuses the chart's, which are
		// drawn inside the same panel and belong to a handle it does not hold.
		if (intents.activate && this.mfd?.ownsPanel) this.mfd.activate();
		else if (intents.activate && !this.liveCockpit.activateFocus())
			this.activateChartRow(this.liveCockpit.focusedElement());
		this.runPadPresses(intents.buttons, context);
	}

	/**
	 * Whether the chart has taken the right stick this frame.
	 *
	 * The one thing a stick still *does* inside a console — everything else it
	 * would have done is suspended there, which is the principal's reversal.
	 *
	 * **This paragraph said the opposite for four rounds.** It described the
	 * pre-reversal world, where a console kept the sticks and this was the one
	 * place that claimed one: "the left stick still rolls, the triggers still
	 * trim". Neither is true now — `padFlightAxes` returns nothing at all in a
	 * console, and the same diff's test asserts a pulled trigger reads `0` there.
	 * A fourth copy of "does this context fly?", surviving beside the
	 * `contextFliesShip` that was introduced to end exactly that. Sage found it.
	 *
	 * What remains true is why the chart gets its stick when nothing else does:
	 * the mouse already behaves this way, since dragging the chart means leaving
	 * pointer lock, so the pointer cannot orbit the cluster and fly at the same
	 * instant either.
	 */
	private chartHasStick(): boolean {
		return (
			this.chart !== null &&
			this.view === "cockpit" &&
			this.headLook === "left" &&
			this.leftTab === "Galaxy Map"
		);
	}

	/**
	 * Orbit the chart from the right stick.
	 *
	 * Driven from `animate` rather than from `step`, because `step` returns
	 * early while docked (§12 suspends flight) and the chart is readable there —
	 * a camera that froze on arrival would be a chart the player could not turn
	 * exactly when they are planning the next leg.
	 *
	 * The stick is a rate and `orbit` takes pixels, so the product is a *pixel
	 * rate*: a full deflection sweeps `CHART_ORBIT_PX_PER_S` pixels of drag per
	 * second, which is the unit the pointer hands it.
	 */
	private stepChartOrbit(dt: number) {
		// **The modal check is here as well as in `padFlightAxes`.** This method
		// reads `frame.axes` raw rather than going through that function, so the
		// settings screen — which takes the *whole* pad — was leaving the right
		// stick turning the chart behind the dialog. Sage found it, round 1.
		if (dt <= 0 || this.padContext() === "modal" || !this.chartHasStick())
			return;
		const frame = this.padFrame;
		if (!frame?.connected) return;
		const dx = frame.axes.rightX * CHART_ORBIT_PX_PER_S * dt;
		const dy = frame.axes.rightY * CHART_ORBIT_PX_PER_S * dt;
		if (dx === 0 && dy === 0) return;
		this.chart?.handle.orbit(dx, dy);
	}

	/**
	 * Work one of the chart's own controls from the pad.
	 *
	 * **Through `GalaxyChart.handle`, which is the chart's own API** — not
	 * through a synthetic click on the element. The element is only how the
	 * cursor *names* the row; what it does is a method call, the same one the
	 * chart's own click listener makes.
	 *
	 * `haze` and the jump budget are toggles rather than commands, so each is
	 * read before it is written: the button publishes its state in
	 * `aria-pressed`, and the budget lives on the finder's filter.
	 */
	private activateChartRow(element: HTMLElement | null) {
		const chart = this.chart?.handle;
		if (!element || !chart) return;
		const data = element.dataset;
		if (data.mapHaze !== undefined) {
			chart.setHaze(!chart.state.haze);
		} else if (data.mapCourse !== undefined) {
			chart.commitCourse();
		} else if (data.mapClear !== undefined) {
			// The chart's own Clear action, not a reconstruction of it. Round 3
			// had this dropping the course alone while the mouse listener also
			// deselected; round 4 made both call one named action rather than
			// leaving two copies to be kept in step. Sage, both times.
			chart.clearAll();
		} else if (data.mapFinderEconomy !== undefined) {
			chart.toggleFinderEconomy(Number(data.mapFinderEconomy));
		} else if (data.mapFinderBudgetDown !== undefined) {
			chart.stepFinderBudget(-1);
		} else if (data.mapFinderBudgetUp !== undefined) {
			chart.stepFinderBudget(1);
		} else if (data.mapFinderCentre !== undefined) {
			chart.centreOn(Number(data.mapFinderCentre));
		} else if (data.mapFinderRow !== undefined) {
			chart.select(Number(data.mapFinderRow));
		}
	}

	/**
	 * Read the pad, once per frame, and act on its edges.
	 *
	 * Called from `animate` before `step`, so a press and the frame it belongs
	 * to are the same frame. `poll` is the only thing in the module that touches
	 * `navigator`, and calling it twice in one frame would leave the second call
	 * with an empty `pressed` set — so there is exactly one caller.
	 */
	private pollPad() {
		const frame = this.pad.poll();
		this.padFrame = frame;
		if (deathFrameView.padPress(frame.pressed.size > 0)) {
			this.padAnalogPrevious = frame;
			return;
		}
		// Read once, here, even with no pad attached: `step` and
		// `hasControlInput` read the cached value, and a stale one would answer
		// for a panel that has since closed.
		this.consoleDrawnThisFrame = this.consoleIsDrawn();
		this.padContextThisFrame = this.readPadContext(this.consoleDrawnThisFrame);
		if (this.courierDeckActive && this.consoleDrawnThisFrame)
			this.mouseFiring = false;
		if (this.mfd?.lowered && this.padContextThisFrame !== "console")
			this.mfd.hands.release();
		// **Told, not guessed, and told *after* the read.** The console cannot
		// see which context owns the pad — `readPadContext` answers `instrument`
		// and `modal` before it ever asks whether a console is drawn — so a panel
		// merely *on screen* was wearing the marker while something else held the
		// pad. The game knows, so the game says. Written first, this read last
		// frame's context and the marker lagged a frame; the comment claiming it
		// came after was wrong before this line moved.
		this.liveCockpit.setPadHolds(
			frame.connected && this.padContextThisFrame === "console",
		);
		if (!frame.connected) return;
		const context = this.padContextThisFrame;
		// **The modal is fed before anything else reads the frame, and it is
		// fed the frame *before* this one too.** `capturedTrigger` takes an
		// edge and not a level, because a player who was flying with the stick
		// over and turned their head to open this has not let go of it — a
		// level reading records that stick on the first frame. Nothing below
		// runs in this context: `padIntents` reports nothing at all there, so
		// the `acted` read and the dispatch are both empty by construction
		// rather than by a branch.
		// **Advanced before the modal is offered anything, and that ordering is
		// the whole fix.** The modal draws inside `offer`, and a throw there —
		// `escapeHtml` on an undefined sentence, which is what a refusal keyed
		// on the trigger's *kind* produced — propagates out of `pollPad` and
		// skips every line after it. So the previous reading never advanced,
		// `capturedTrigger` compared a deflected stick against rest forever,
		// and the modal was re-offered the same stick on all forty frames of
		// the probe's window. One crash, two symptoms, and the edge C10 rests
		// on was the one that looked like an independent bug.
		//
		// A consumer must not be able to break an input invariant by failing.
		const previous = this.padAnalogPrevious;
		this.padAnalogPrevious = frame;
		if (context === "capture") {
			const caught = capturedTrigger(frame, previous);
			if (caught) this.captureModal?.offer(caught);
		}
		const intents = padIntents(frame, context, this.comms.listOnGlass);
		// **What a press *reaches*, not that one stood for a key.** The old
		// reading was `intents.keys.length > 0`, and a button is not a key any
		// more — every unclaimed press is reported now, including the ones the
		// layout binds to nothing, so counting them would sound the notice for
		// Square and for `home`.
		const acted =
			this.padPressIds(intents.buttons, context).length > 0 || intents.activate;
		if (context !== "flight") {
			this.applyPanelIntents(intents, context);
			if (acted) this.padAudioNotice();
			return;
		}
		if (intents.instrument) this.perfPanel?.setFocused(true);
		// Through the layout, not through a second copy of what each button
		// does. The pad presses a row; one implementation stays one.
		this.runPadPresses(intents.buttons, context);
		// **After the dispatch, not before it.** `command` opens by clearing
		// `jumpNotice` — #187's "dismissed by playing" — so a notice written
		// first was wiped by the very press that triggered it, and the once-only
		// flag was already spent. The player got silence and no explanation.
		// Sage found it, round 1.
		if (acted) this.padAudioNotice();
	}

	/**
	 * Say once that the pad cannot make a sound.
	 *
	 * A gamepad button is not an *activation triggering input event* — the HTML
	 * specification's list is pointer, keyboard and touch — so it cannot open an
	 * `AudioContext`. A session begun on the pad and played without touching the
	 * keyboard or mouse is therefore silent, and the player has no way to guess
	 * why. Any key or click unlocks it.
	 *
	 * Said on the first pad *action* rather than on the first connected frame,
	 * because the browser hides a pad until a button is pressed and that first
	 * press is deliberately swallowed as a wake-up.
	 */
	private padAudioNotice() {
		if (this.padAudioNoticeSaid || !this.audio.silent) return;
		this.padAudioNoticeSaid = true;
		this.jumpNotice = "PAD: press any key or click once to enable sound";
	}

	private onKey(e: KeyboardEvent, down: boolean) {
		// #377's law: `keyDispatch` owns what an event may reach — releases,
		// the Ctrl and Meta rules, Alt chords on the physical key, and which
		// defaults the browser keeps — and it is asked first, so the Requests
		// surface below acts on its answer rather than on a copy of it.
		const route = this.keys.route({
			key: e.key,
			code: e.code,
			down,
			repeat: e.repeat,
			altKey: e.altKey,
			ctrlKey: e.ctrlKey,
			metaKey: e.metaKey,
			// #380: typing into the Navigation filter or FIND SYSTEM is not flying.
			editable: isEditable(e.target),
		});
		// An `if` chain and not a `switch`: `tests/lib/source-scan.ts` reads every
		// `case "…":` in this file as a key binding, and the route kinds are not
		// keys.
		if (route.kind === "release") {
			// `this.keys.route` has already let go of the key, before any panel
			// below could claim it. `keysPhysicallyDown` is not cleared here: a
			// screen may stop the keyup before it bubbles this far, so it is let
			// go of in the capture phase (`releasePhysicalKey`).
			return;
		}
		// **The rebind modal takes every key that is left, and takes it here**
		// (#369 D9). After the release, because a key held when the modal opened
		// must still be let go of — the same ordering #380's field gate has, and
		// for the same reason. Before everything else, because every remaining
		// route is a *candidate* rather than a command: a chord, a walked
		// surface and an ordinary press are all things a player may want bound.
		//
		// `Escape` is the exception and it is not a hole: it is the keyboard's
		// universal way out of a screen, the modal is a screen, and a player who
		// binds a control to `Escape` has bound it to the thing every dialog in
		// this game closes on. The *click* is the guaranteed exit (#370's
		// premise); this is the courtesy one.
		if (this.captureModal?.isOpen()) {
			// **A browser shortcut is left alone, and `preventDefault` moved
			// below this to make that true** (sage round 6 on #497). The guard
			// stopped `Cmd+R` being *captured* and still ate it, which is the
			// worse half: the player got neither the binding nor the reload.
			// `keyDispatch` refuses both combinations for the game's own
			// reasons; this refuses them for the browser's.
			if (e.metaKey || e.ctrlKey) return;
			e.preventDefault();
			if (e.key === "Escape") {
				this.captureModal.close();
				return;
			}
			// **A modifier on its own is not a candidate** (sage round 3 on
			// #497). A lone `Shift` — the first half of `Shift+/`, which is how
			// this tab is opened — arrived as a key called `shift` with a live
			// "Bind it" beside it. The same for `Alt`, which is the *prefix* of
			// every chord this game has, and for `Meta`, whose own keydown
			// would otherwise be bound while `preventDefault` ate the browser
			// shortcut the player was reaching for.
			//
			// **And a repeat is the same press.** Held down, every repeat ran a
			// whole `rebind`, a `layoutOf` freeze, a `collisions` scan and an
			// `innerHTML` replacement at the OS repeat rate, all to produce the
			// answer already on screen.
			if (e.repeat || MODIFIER_KEYS.has(e.key)) return;
			this.captureModal.offer({
				kind: "key",
				// **Option makes the character untrustworthy, and only here is
				// that a known fact.** `Alt+Q` on macOS arrives as `œ`, and a
				// row that is not itself a chord drops the `alt` — so without
				// this the capture stored `œ` for a key the player pressed as
				// `Q`. `movedTrigger` applies the same rule to a *chord*,
				// which is a different fact about a different thing (sage
				// rounds 4 and 5 on #497).
				key: e.altKey ? codeKey(e.code) : e.key.toLowerCase(),
				code: e.code,
				...(route.kind === "chord" ? { alt: true as const } : {}),
			});
			return;
		}
		if (e.key === "Escape" && this.dismissRungNotice()) this.updateCockpit();
		if (route.kind === "swallow") {
			return;
		}
		const deck = this.courierDeckActive ? this.mfd : null;
		const requests =
			this.view === "cockpit" &&
			(this.liveCockpit?.requestsSurfaceOpen() ||
				(deck?.side && deck.title !== "Galaxy Map"));
		if (
			requests &&
			route.kind === "key" &&
			route.key === " " &&
			e.target instanceof HTMLButtonElement &&
			e.target.hasAttribute("data-live-request-action")
		) {
			// Native buttons activate on Space release. Do not fire or prevent it.
			return;
		}
		if (
			requests &&
			this.liveCockpit &&
			route.kind === "key" &&
			// Walking the surface is a command, so a key held under Ctrl flies
			// instead, as it does everywhere else (#377).
			route.commands
		) {
			// The list of five keys this asked about is the registry's now: the
			// `panel.*` rows carry `surface: "requests"`, which is the third axis
			// of a `Scope` and the one that says a key is a screen's rather than
			// the ship's (#381).
			const walking = resolveKey(this.bindings, {
				key: route.key,
				code: e.code,
				surface: "requests",
				view: this.view,
			});
			if (walking.length > 0) {
				e.preventDefault();
				if (route.oneShot)
					for (const id of walking) this.panelCommand(id, e.target);
				return;
			}
		}
		if (route.kind === "chord") {
			// **The law said it is a chord; the layout says what it reaches**
			// (#381 S4). `keyDispatch` no longer carries a code-to-key table, so
			// an Alt press the layout does not bind runs no command here and is
			// held as its own key (`unboundChordKey`), and the default is
			// prevented on this route either way.
			//
			// **And the cockpit guard this branch carried is gone, not
			// relocated.** It existed because a chord stood for a key and `2`
			// would have recentred the chase camera through `view.orbitCentre`.
			// The three chords are authored on `views: COCKPIT` commands and
			// `resolveKey` compares `alt`, so an unqualified chase row can never
			// answer an Alt fact — `tests/commands.test.ts` holds that a chase
			// `Alt+↑` reaches nothing, which is what licensed deleting the
			// second copy rather than an argument that it was safe.
			e.preventDefault();
			const facts = { key: route.key, code: route.code, view: this.view };
			const flown = unboundChordKey(this.bindings, facts);
			if (flown !== null) {
				this.keys.press(flown, e.code);
				this.keysPhysicallyDown.press(flown, e.code);
				return;
			}
			if (route.oneShot)
				for (const id of resolveKey(this.bindings, { ...facts, alt: true }))
					this.command(id);
			return;
		}
		this.keys.press(route.key, e.code);
		this.keysPhysicallyDown.press(route.key, e.code);
		// One-shot commands fire on the press, not on the held state: engaging
		// cruise and stepping a dial are events, and reading them out of `keys`
		// each frame would repeat them sixty times a second.
		if (route.oneShot)
			// The layout in force, and the physical key beside the character:
			// `resolveKey` prefers the code where a row carries one, which is
			// what keeps an AZERTY pilot's fingers where they were (#369 D7).
			// **A pressed command only** — the held set below is characters, so
			// a held command is reached by character; `resolveKey`'s own note
			// says why and which node owns the rest.
			for (const id of resolveKey(this.bindings, {
				key: route.key,
				code: e.code,
				view: this.view,
				// While `?perf` is up, its keys are its own: `b` toggles bloom
				// on the panel's listener and does not cycle the fire group (#892).
				perfPanel: this.perfPanel !== null,
			}))
				this.command(id);
		if (route.prevent) e.preventDefault();
	}

	/**
	 * The discrete controls: the regime, the target, and the tuning dials.
	 *
	 * The dials are why this node is a prototype rather than an implementation.
	 * Every one of them steps a number the spec *derived* (§10 lists the two most
	 * likely to be wrong), and the judgement being asked for — is a 68-second leg
	 * a journey or dead time — can only be made by flying the same leg at two
	 * settings and preferring one. Rebuilding between them would put a minute
	 * and a page reload between the two things being compared, which is exactly
	 * long enough to forget what the first one felt like.
	 */
	private command(id: CommandId) {
		if (this.photoMode && !PHOTO_MODE_COMMANDS.has(id)) return;
		// #530 D2: while the opening runs, one key answers — the one that skips
		// a traversal skips the opening too — and every other is ignored, so
		// nothing a pilot presses can make a watched run differ from a skipped
		// one.
		if (this.openingActive) {
			if (id === "dock.launch") this.skipOpening();
			return;
		}
		// **The jump notice is dismissed by playing** (#187). It is the last
		// thing that happened — a refusal, a commitment, an arrival — and it
		// holds the one prompt line until the pilot does something, which is the
		// only clock this glass has: a timeout would need a lifetime no spec
		// states, and a message that vanished on its own is one a pilot looking
		// at the scanner never read. `chargeJump` clears and rewrites it, so the
		// jump key itself is not a dismissal.
		// **Not while the drive is charging.** The dismissal exists so a refusal
		// clears on the next key; during the wind-up the same line is carrying
		// the countdown, and blanking it left an empty prompt for the rest of
		// the window — the exact failure `chargeJump`'s comment says it fixed,
		// reintroduced through the dismissal path (sage round 2).
		if (this.jumpNotice && id !== "fly.jump" && !charging(this.jumpCharge))
			this.jumpNotice = "";
		switch (id) {
			case "view.photo":
				this.togglePhotoMode();
				return;
			// The view guards these three carried are the registry's now: all
			// three rows are `views: COCKPIT`, so `resolveKey` never hands the
			// chase view one. `2` was one case with an `else` for the same
			// reason and is two commands here, which is what #369 D4 says it is.
			case "view.headPort":
				this.turnMfd("left");
				return;
			case "view.headForward":
				this.setHeadLook("forward");
				return;
			case "view.orbitCentre":
				// The whole pose, not its yaw: astern is level as well (node #691).
				this.leg.chaseOrbit = ORBIT_ASTERN;
				return;
			case "view.headStarboard":
				this.turnMfd("right");
				return;
			case "view.radar":
				if (this.courierDeckActive) this.mfd!.toggleRadar();
				return;
			case "view.seatSwap":
				if (this.courierDeckActive) this.mfd!.toggleHands();
				if (this.cabinId === "miner")
					this.setMinerSeat(this.minerSeat === "pilot" ? "miner" : "pilot");
				return;
			// **The settings screen's own door, folded here in #381 S4.** It
			// was `settings-panel.ts`'s window listener, which made `z` the
			// panel's key rather than the registry's — so #369 D12's "`z` is
			// an ordinary command and can be moved" was false: a rebound
			// `system.settings` still opened on `z`, and the key the player
			// chose did nothing. S2 deferred the fold with a reason ("a folded
			// open-trigger before that route exists is a door a rebind can
			// lock") and the route is this slice's `Controls` tab door.
			//
			// The panel still owns the keyboard while it is *up*, including
			// the key that closes it; only the opening moved.
			case "system.settings":
				// **Not behind the Commander overlay**, which the settings
				// panel's own listener used to check before #381 S4 folded
				// this open here. The check is not restated: that overlay
				// takes `keydown` in the *capture* phase and calls
				// `stopPropagation`, and this handler is on `window` in the
				// bubble phase — so an event it claims never arrives. The old
				// guard existed because the two panels were *sibling* capture
				// listeners, where a stop does not reach across.
				// Driven in a headed browser to check that rather than reason
				// it: with the overlay open, `z` leaves the settings screen
				// closed.
				this.settingsPanel?.open();
				return;
			// **The Commander overlay's, folded here in #381 S5** for the same
			// reason and on the same terms. It opened on `COMMANDER_KEY` from
			// its own listener, so the registry offered a key for rebinding
			// that moved nothing: rebound to `4`, the tab printed `4`, `4` did
			// nothing and `9` still opened the screen. The `Controls` tab's
			// Commanders door is the route no rebind can lock, which is what S2
			// and S4 waited for. Not behind the settings screen, for the
			// capture-phase reason the case above gives.
			case "system.commander":
				this.commanderOverlay?.open();
				return;
			// #406. The same door as the two screens above, and for their reason:
			// the registry owns the opening key so a rebind moves it.
			case "system.postcard":
				void this.openPostcardWithModels();
				return;
			// #377, the principal's ruling: `F1` beside `?`. A bare key with no
			// Shift in it, so it does not move the throttle on the way in.
			case "view.reference": {
				if (this.courierDeckActive) {
					if (this.mfd?.title === "Controls") this.mfd.open(null);
					else this.mfd!.openPage("left", "Controls");
					return;
				}
				// #370 D3: the Controls tab, by head-look. `controlsKeyMove` owns the
				// law, including the abstentions: silent outside the cockpit view,
				// which `1` and `3` share, and silent while docked, which they do
				// not. **That docked asymmetry is deliberate** — head-look still
				// works docked and `3` still turns the head, but the station console
				// on the forward wall owns the docked screen (§8, M2).
				const move = controlsKeyMove({
					view: this.view,
					dockPhase: this.dock.phase,
					headLook: this.headLook,
					rightTab: this.rightTab,
					restoreTab: this.controlsRestoreTab,
				});
				if (!move) return;
				this.rightTab = move.rightTab;
				this.controlsRestoreTab = move.restoreTab;
				this.setHeadLook(move.headLook);
				return;
			}
			case "fight.rigIncoming":
				if (this.combatRig?.command("fight.rigIncoming")) return;
				break;
			case "fight.rigEcm":
				if (this.combatRig?.command("fight.rigEcm")) return;
				break;
			case "fight.launchMissile":
				this.fireMissile();
				return;
			case "fight.ecm":
				this.fireEcm();
				return;
			case "fly.cruise":
				if (this.leg.regime === "cruise") this.dropOut("dropped by the player");
				else if (this.leg.spoolLeftS > 0) this.cancelSpoolUp();
				else this.engageCruise();
				return;
			case "fly.jump":
				// §8's jump, on the one key left.
				//
				// **A key rather than a button on the chart**, and not the letter
				// it wants: `h` is the perf panel's, and the comment on `Enter`
				// below is right that every letter is bound —
				// `tests/perf-panel-keys.test.ts` is what says so rather than a
				// count. The chart is where a *course* is chosen (#11's set
				// course, #70's "which tab, never which application"); this is
				// only the commitment, and it has to be reachable from the flight
				// view because §8's window is a thing you are vulnerable inside.
				this.chargeJump();
				return;
			case "fight.targetNext":
				this.cycleTarget(1);
				return;
			case "fight.targetPrevious":
				this.cycleTarget(-1);
				return;
			case "fight.faceTarget":
				this.beginFaceTurn();
				return;
			case "fight.drillHold":
				this.toggleDrillHold();
				break;
			case "fight.cycleFireGroup":
				this.cycleFireGroup();
				return;
			case "dock.clearance":
				// §6's request. A no-op outside `VICINITY_KM`, which is a refusal
				// to answer rather than a denial — see `requestClearance`.
				this.requestDockingClearance();
				return;
			case "comms.talk":
				this.comms.talk();
				return;
			case "comms.next":
				this.comms.walk(1);
				return;
			case "comms.previous":
				this.comms.walk(-1);
				return;
			case "dock.computer":
				this.toggleDockingComputer();
				return;
			case "dock.launch":
				// §12.2's launch, and obligation 5's skip, on one key.
				//
				// **A key, and deliberately not a screen.** M9 puts the launch
				// control on the Flight console and #70 owns that surface; §12 owns
				// what happens after it is pressed, and a binding is the smallest
				// thing that makes the motion reachable without deciding #70's
				// layout by implementation.
				//
				// **`Enter` rather than a letter, because every letter was taken** —
				// by the flight and dial bindings of the time, plus `PERF_KEYS`,
				// `RESTORE_KEY` and `SETTINGS_KEY`, which
				// `tests/perf-panel-keys.test.ts` enforces are not flight bindings
				// — bar `b`, which the panel shares with the fire-group cycle (#892).
				//
				// Press to launch, press again to skip the traversal: one key, and
				// the second press is the skip §12.2 makes unconditional. **Both
				// traversals skip since §13.3**, which retired E4's per-station-type
				// flags rather than implementing them — this said the skip refused on
				// an arrival for a round after that stopped being true, and
				// `canSkipTraversal` carries the argument.
				if (this.dock.phase === "docked") this.launch();
				else this.skipDockTraversal();
				return;
			case "fly.assist":
				// #5's assist toggle. Not in force inside cruise (#10 §1), where the
				// regime is nose-locked — the state is kept and applied on exit.
				this.assist = !this.assist;
				return;
			case "view.toggle":
				if (this.photoMode) {
					this.togglePhotoMode();
					return;
				}
				this.view = this.view === "cockpit" ? "chase" : "cockpit";
				if (this.view === "chase") this.setHeadLook("forward");
				return;
			case "view.fov":
				if (this.view === "cockpit")
					this.settings.set(
						"cockpitFov",
						this.settings.value.cockpitFov === "normal" ? "wide" : "normal",
					);
				return;
			case "tune.reset":
				// Back to the spec's own figures, from wherever the tuning has got
				// to. The reset is what makes the dials safe to wander with.
				this.cruiseParams = { ...DEFAULT_CRUISE };
				return;
			case "tune.exponentUp":
				this.dial("exponent", EXPONENT_DIAL, 1);
				return;
			case "tune.exponentDown":
				this.dial("exponent", EXPONENT_DIAL, -1);
				return;
			case "tune.vMaxUp":
				this.dial("vMaxKms", V_MAX_DIAL_C, 1, IN_C);
				return;
			case "tune.vMaxDown":
				this.dial("vMaxKms", V_MAX_DIAL_C, -1, IN_C);
				return;
			case "tune.dropRadiusUp":
				this.dial("dropRadiusKm", DROP_RADIUS_DIAL_KM, 1);
				return;
			case "tune.dropRadiusDown":
				this.dial("dropRadiusKm", DROP_RADIUS_DIAL_KM, -1);
				return;
			case "tune.dropSpeedUp":
				this.dial("dropSpeedKms", DROP_SPEED_DIAL_KMS, 1);
				return;
			case "tune.dropSpeedDown":
				this.dial("dropSpeedKms", DROP_SPEED_DIAL_KMS, -1);
				return;
			case "tune.vicinityUp":
				this.dial("vicinityKm", VICINITY_DIAL_KM, 1);
				return;
			case "tune.vicinityDown":
				this.dial("vicinityKm", VICINITY_DIAL_KM, -1);
				return;
			case "tune.approachLeadUp":
				this.dial("approachLeadS", APPROACH_LEAD_DIAL_S, 1);
				return;
			case "tune.approachLeadDown":
				this.dial("approachLeadS", APPROACH_LEAD_DIAL_S, -1);
				return;
			default:
		}
	}

	/**
	 * Walking the one console surface that claims the keyboard.
	 *
	 * Its own switch rather than a branch of `command`, because these five are
	 * the *surface's* and not the ship's: the same arrows fly outside it, and
	 * `resolveKey` tells the two apart on `Scope.surface` rather than on a key.
	 */
	private panelCommand(id: CommandId, target: EventTarget | null) {
		if (!this.liveCockpit) return;
		// Arrow walking hands input back to the shared cursor. A native button
		// left focused would otherwise steal the following Enter — and the
		// activation itself is what that Enter *is*, so it keeps its focus.
		if (id !== "panel.activate" && target instanceof HTMLElement) target.blur();
		switch (id) {
			case "panel.activate":
				if (this.mfd?.ownsPanel) this.mfd.activate();
				else this.liveCockpit.activateKeyboardFocus(target);
				return;
			case "panel.tabPrevious":
				this.stepMfd(-1);
				return;
			case "panel.tabNext":
				this.stepMfd(1);
				return;
			case "panel.cursorUp":
				this.stepConsoleFocus(-1);
				return;
			case "panel.cursorDown":
				this.stepConsoleFocus(1);
				return;
			default:
		}
	}

	/**
	 * Move one command onto a new trigger, in the layout in force.
	 *
	 * Public, and reachable as `__seelite.rebindCommand(...)`, because a probe
	 * has to be able to fly a layout that is **not** the shipped one: a check
	 * that the table changed has not checked that the ship flew, and no probe
	 * on `main` could produce that case. It is not probe-only machinery
	 * either — the two slices after this one set the layout from a saved row
	 * and from the capture modal, and both arrive here.
	 *
	 * It throws on a trigger the command does not have, for `rebind`'s reason:
	 * a silent no-op is a rebind screen that reports success and moves
	 * nothing.
	 */
	rebindCommand(command: CommandId, from: Trigger, to: Trigger) {
		this.commitLayout(rebind(this.bindings, command, from, to));
	}

	/**
	 * Put a shipped layout in force, and drop the player's moves (#639) —
	 * the principal's ruling: a move is a diff against one table.
	 *
	 * The settings row's step, and reachable as `__seelite.selectLayout(...)`
	 * so a probe flies the layout the player selects rather than one it built.
	 * The row's note names what a switch drops before the player makes it.
	 */
	selectLayout(name: LayoutName) {
		this.commitLayout(shippedOf(name));
	}

	/**
	 * The layout in force, and the catalogue drawn from it.
	 *
	 * Readers rather than public fields, because the capture modal has to ask
	 * *each time*: a bind commits a new layout under it, and a value handed
	 * over once would diagnose the table as it stood when the modal opened.
	 */
	layoutInForce(): Layout {
		return this.bindings;
	}

	controlsNow(): ControlsCatalogue {
		return controlsCatalogue(this.bindings, this.layoutNotices);
	}

	/**
	 * A screen's own command, read from the layout in force each time (#381
	 * S5).
	 *
	 * `reaches` asks the same `keyDispatch` and `resolveKey` the open went
	 * through, so the key that opens a screen, the key that closes it and the
	 * key its footer prints are one answer. That is the close half of #422's
	 * question — the panels compared a raw `e.key` against a constant while
	 * the dispatch lowercased first — answered the way S4 already answered
	 * the open half. A dispatch that is not a plain press (a chord, a
	 * release, a typed field) reaches nothing here, as it would open nothing.
	 */
	ownKey(id: CommandId): OwnKey {
		return {
			names: () => boundNames(this.bindings, id, onKeyboard),
			reaches: (e) => {
				const route = keyDispatch({
					key: e.key,
					code: e.code,
					down: true,
					repeat: e.repeat,
					altKey: e.altKey,
					ctrlKey: e.ctrlKey,
					metaKey: e.metaKey,
					editable: isEditable(e.target),
				});
				return (
					route.kind === "key" &&
					route.oneShot &&
					resolveKey(this.bindings, {
						key: route.key,
						code: e.code,
						view: this.view,
					}).includes(id)
				);
			},
		};
	}

	/**
	 * Put a layout in force, save it, and say what that changed.
	 *
	 * **`rebindCommand`'s body, lifted out for the capture modal** (#381 S4).
	 * The modal does not arrive with a command and two triggers: it arrives
	 * with the candidate `proposedRebind` already built and already diagnosed,
	 * and re-deriving it here from the pieces would be a second `rebind` of the
	 * same move — a second chance to disagree with the warning the player has
	 * just read and accepted.
	 */
	commitLayout(layout: Layout) {
		this.bindings = layout;
		// **A write retires the blob's own notices, and a refusal does not.**
		// Every notice the boot produced is a fact about the blob that was
		// read: that it had no version this build knows, that a row in it
		// could not be applied. A successful save has replaced that blob, so
		// none of them describes anything any more — and the first pass kept
		// them, so the tab printed `PLAYER LAYOUT` beside "the default layout
		// is in force" for the rest of the session (sage round 1). A *refused*
		// write leaves the old blob exactly where it was, and every one of
		// those notices is still true.
		//
		// **And a refusal says so on its own.** Saying nothing when there was
		// no earlier blob to complain about was the same silent failure this
		// slice exists to abolish: the rebind flies, survives nothing, and
		// tells the player neither (sage round 2).
		if (saveLayout(this.bindings)) {
			this.storedNotices = [];
			this.layoutUnsaved = false;
		} else this.layoutUnsaved = true;
		this.refreshNotices();
		this.publishControls();
	}

	/**
	 * What the band is made of, in one place.
	 *
	 * The blob's own notices while they are still true, whether the last write
	 * landed, and the collisions in the table as it stands — a collision is
	 * not a fact about the blob at all, so it is asked again every time. The
	 * boot path and `rebindCommand` both said this, and two statements of one
	 * rule have to be kept in step (sage round 2).
	 */
	private refreshNotices() {
		this.layoutNotices = [
			...this.storedNotices,
			...(this.layoutUnsaved
				? [{ kind: "unsaved" } as const satisfies LayoutNotice]
				: []),
			...collisionNotices(this.bindings),
		];
	}

	/**
	 * Hand the Controls tab the layout it is flying.
	 *
	 * Pushed rather than pulled, because `LiveCockpit` renders from a state
	 * struct that is rebuilt every frame and a binding table changes twice a
	 * session; threading it through that struct would rebuild the catalogue
	 * sixty times a second to print the same rows.
	 */
	private publishControls() {
		this.liveCockpit?.setControls(
			controlsCatalogue(this.bindings, this.layoutNotices),
		);
	}

	/**
	 * Run what the pad's unclaimed presses reach, in this context.
	 *
	 * **Through the layout in force, which is the whole of #381 S4's first
	 * step.** This was `commandKey(key)`: `padIntents` handed over a *key*
	 * through `PAD_FLIGHT_KEYS` and an Alt chord handed one over through
	 * `ALT_CHORDS`, and both were resolved against `DEFAULT_BINDINGS` rather
	 * than against `this.bindings`. That bought one property — a keyboard
	 * rebind could not move a pad button — and paid for it with the one the
	 * capture modal needs, because a button whose meaning lives in a table the
	 * player's layout is not cannot be rebound at all. A pad button is a row of
	 * the layout now, so moving the *key* row leaves the *button* row alone and
	 * the property survives without the table.
	 */
	private runPadPresses(
		buttons: readonly PadButtonName[],
		context: PadContext,
	) {
		for (const id of this.padPressIds(buttons, context)) this.command(id);
	}

	/**
	 * What these presses reach, once.
	 *
	 * One loop, because the two callers below built the same facts literal and
	 * asked `resolvePad` the same question — one to run the answer and one to
	 * test it for emptiness (sage round 2 on #497).
	 */
	private padPressIds(
		buttons: readonly PadButtonName[],
		context: PadContext,
	): CommandId[] {
		return buttons.flatMap((button) =>
			resolvePad(this.bindings, {
				button,
				context,
				view: this.view,
				moment: this.padMoment(),
			}),
		);
	}

	/**
	 * Has the player taken the stick this frame?
	 *
	 * A named predicate rather than a six-term disjunction inside `step`,
	 * because the next input source added has to be threaded somewhere and an
	 * unnamed boolean is the wrong somewhere. The mouse terms are read here and
	 * consumed below in the same step on every path — the autopilot branch
	 * zeroes them before returning, and the hand-flown path folds them into
	 * `impulse` — so nothing carries a delta into a later frame.
	 */
	private hasControlInput(
		yaw: number,
		pitch: number,
		roll: number,
		dragged: number | null,
	): boolean {
		// A held throttle key during the opening is not the pilot taking the
		// stick: it would cancel the station's computer mid-run-in (#535).
		if (this.openingActive) return false;
		// Read once for both of the pad's terms below.
		const pad = padFlightAxes(this.padFrame, this.padContext());
		return (
			yaw !== 0 ||
			pitch !== 0 ||
			roll !== 0 ||
			// §7 counts the throttle. Leaving it out was worse than no cancel:
			// `stepDockingComputer` overwrites `this.throttle` on the same frame,
			// so a player pushing the throttle got neither a cancel nor an effect.
			this.held("fly.throttleUp") ||
			this.held("fly.throttleDown") ||
			// A strafe and a vent fired by hand are the pilot taking the ship
			// as surely as a turn is (#620).
			STRAFE_COMMANDS.some((id) => this.held(id)) ||
			VENT_COMMANDS.some(({ id }) => this.held(id)) ||
			pad.heave !== 0 ||
			// The pad's trim counts for the same reason the keys do. The sticks
			// are already in `yaw`/`pitch`/`roll` above, and they reach here
			// **deadzoned** — `applyRadialDeadzone` returns a hard zero inside
			// the zone, so a resting stick cannot disengage an autopilot the
			// player never touched (#283's F3).
			pad.throttleTrim !== 0 ||
			dragged !== null ||
			(this.courierDeckActive && !!this.mfd?.hands.input.trim) ||
			// **Only while flying.** A panel swallows the pointer delta below, so
			// counting it here would let a mouse moved over an open console
			// disengage the docking computer without touching the ship.
			(contextFliesShip(this.padContext()) &&
				(this.mouseDx !== 0 || this.mouseDy !== 0))
		);
	}

	/**
	 * Mount or take down the Galaxy Map tab's chart.
	 *
	 * The import is dynamic because `galaxy-map.ts` pulls in its own scene, and
	 * a player who never opens the tab should not pay for it in the initial
	 * bundle. `tests/nav-list.test.ts` pins that no module in `src/`
	 * statically imports it, because a stray value import would fold the chunk back in
	 * without changing a line of this method.
	 *
	 * The **generation counter** is what the await costs. Disposal is
	 * synchronous and mounting is not, so a player toggling the tab twice
	 * inside one chunk load has two mounts in flight against a `this.chart`
	 * that is already `null`: the older one resolves last, overwrites the field,
	 * and the newer chart is left running with nothing holding its `dispose`.
	 * `host.isConnected` does not see this — the first host can still be
	 * attached. Only "am I still the current request" does.
	 */
	private setChartHost(host: HTMLElement | null) {
		const generation = ++this.chartGeneration;
		this.chart?.dispose();
		this.chart = null;
		if (!host) return;
		import("./galaxy-map")
			.then(({ mountGalaxyChart }) => {
				if (!host.isConnected) return;
				const chart = mountGalaxyChart({
					host,
					worldSeed: this.world.seed,
					galaxyIndex: this.world.system.record.galaxy,
					currentIndex: this.world.system.record.index,
					// The flown hull's reach (#554): the shell, the lit points,
					// the label, every route and the finder's lists.
					tankLy: this.jumpRangeLy,
					// **Both getters, for the same reason `currentSystem` is one.**
					// Held as values these froze at mount: a jump with the map
					// open runs `observeCurrentSystemRelay` and then
					// `handle.jumpTo`, and `observeSystemRelay` replaces the
					// envelope — so the destination's just-relayed stations
					// rendered `STATUS UNKNOWN` while their ages ticked up.
					// **`NO_KNOWLEDGE`, not a fresh `{}`.** The panel compares the
					// map by identity to decide whether to re-project, and a
					// literal here allocates a new object on every render — so
					// a galaxy with no envelope yet would miss the memo every
					// frame and re-project 256 systems for a map that never
					// changes.
					knowledge: () =>
						this.commerceWorld.galaxies[this.world.system.record.galaxy]
							?.knowledge ?? NO_KNOWLEDGE,
					now: () => this.world.gameTime,
					// The course is the game's, not the chart's (#187) — the chart
					// is disposed on every tab toggle and a course held inside it
					// went with it.
					course: this.course,
					onCourse: (course) => this.setCourseTo(course),
				});
				// Superseded while the chunk was loading. Take it down rather than
				// dropping the handle, which would leak the loop and the context.
				if (generation !== this.chartGeneration) chart.dispose();
				else this.chart = chart;
			})
			.catch((error) => {
				// A stale deploy or an offline reload rejects here. Without this the
				// promise rejects unhandled and the tab is an empty bordered box
				// that looks exactly like a chart still loading.
				console.error("[seelite] galaxy chart failed to load", error);
				if (generation === this.chartGeneration && host.isConnected)
					host.dataset.liveChartError = "true";
			});
	}

	/**
	 * How long to reach one body, seconds — `timeToTarget` for an arbitrary
	 * body rather than the selected one.
	 *
	 * Split out because the Navigation list needs the same figure per row, and
	 * a second implementation of it is how the panel and the instrument beside
	 * it come to disagree about the same trip.
	 */
	private timeToBody(target: Body): number | null {
		const from = this.world.ship.pos;
		const remaining = length(sub(target.pos, from));
		if (remaining <= this.cruiseParams.dropRadiusKm) return 0;

		// **In normal flight the answer is a division, not an integral.** The
		// cruise law is a different regime's arithmetic and would report a minute
		// for a crossing that takes two years at the assist cap — which is exactly
		// the confusion that has to be designed out here rather than papered over:
		// a whole session was spent at full throttle in normal flight watching
		// 0.837 AU not change, because the panel said nothing.
		//
		// A blank was the previous answer and it is worse than a wrong number: it
		// hides the one fact the player needs, which is that *this regime cannot
		// get there*. At rest with the throttle shut the honest question is not
		// "how long at zero" but "how long if I flew there", so the figure falls
		// back to the regime's best speed.
		if (this.leg.regime !== "cruise" && this.leg.spoolLeftS === 0) {
			// **Progress along the line of sight, not absolute speed.** Flying
			// across a target at 20 km/s with the assist off is not approaching it,
			// and an absolute figure reported that leg ten times faster than the
			// ship was actually closing — the same mistake the speed readout below
			// argues against, made by the line beside it.
			//
			// The target's *own* motion is deliberately **not** subtracted here,
			// which is the opposite of what the drop-out does, because the two
			// answer different questions. The drop-out asks "am I arriving", and a
			// station's 30 km/s is the frame that decides it. This asks "how long
			// if I fly there", and a station's orbit is not progress the pilot can
			// spend: subtracting it would swing the readout between 48 days and
			// never as the station came round, while the ship sat still.
			//
			// The floor is the assist cap, because at rest with the throttle shut
			// the honest answer is what the trip would cost, not infinity. A blank
			// is what hid this regime's two-year crossings for a whole session.
			const progress = dot(
				this.world.ship.vel,
				scale(sub(target.pos, from), 1 / remaining),
			);
			// The floor is the cap itself: `cap × throttle` can never exceed it, so a
			// third term for the throttle was arithmetic that could not fire.
			return remaining / Math.max(progress, ASSIST_CAP_KMS);
		}

		// In cruise, `cruise.ts` owns the arithmetic — `legSeconds` integrates the
		// same `speedFor` the ship is flown by, clamp included. The renderer held
		// its own copy of that integration for one round and it had already
		// diverged: keyed to the nearest mass alone, it read ~30× too fast over a
		// station's final approach and omitted the clamp's 16 s entirely.
		return legSeconds(
			from,
			{
				pos: target.pos,
				radiusKm: target.radiusKm,
				// Through `velocityOf`, not `bodyVelocity`: the striker is
				// selectable and is not a world body.
				vel: this.velocityOf(target.id),
			},
			this.masses(),
			this.cruiseParams,
			this.leg.regime === "cruise" ? this.leg.throttle : 1,
		);
	}

	/**
	 * Turn the head to a side console, or back to forward.
	 *
	 * **A camera pan, and not only one.** Flight controls and the ship's nose stay
	 * live — that half is #283's ruling, and a key still flies the ship while the
	 * head is turned. What the turn also does is end the pointer lock's claim on the
	 * mouse, **by drawing a console rather than by anything said here**: the next
	 * frame's `reconcilePointerLock` reads the surface this rendered (#371). Nothing
	 * here releases the pointer, and that is the point: the release belongs to the
	 * drawn surface, so any way a console gets drawn gets it.
	 */
	setHeadLook(headLook: HeadLook) {
		if (headLook === "forward" && (this.mfd?.side || this.mfd?.headsDown)) {
			this.mfd.open(null);
			return;
		}
		this.headLook = headLook;
		this.updateCockpit();
	}

	/**
	 * Step one dial to its neighbouring value, clamped at the ends.
	 *
	 * Clamped rather than wrapping: a dial that wraps from 50 c to 5 c on one
	 * keypress too many changes the thing being judged by a factor of ten
	 * without the player having asked to, and at these speeds that is the
	 * difference between an approach and a system crossing.
	 *
	 * The nearest current value rather than a held index, so the dial still
	 * behaves after a reset or a value set from elsewhere.
	 */
	private dial(
		field:
			| "exponent"
			| "dropRadiusKm"
			| "dropSpeedKms"
			| "vMaxKms"
			| "vicinityKm"
			| "approachLeadS",
		values: number[],
		step: number,
		// Named `unit`, not `scale`: `scale` is the vector helper this file uses
		// everywhere, and a parameter by that name would silently capture it for
		// any vector arithmetic added inside this method.
		unit: { display: (v: number) => number; store: (v: number) => number } = {
			display: (v) => v,
			store: (v) => v,
		},
	) {
		// `v_max`'s list is written in multiples of c, because that is the unit
		// #10 argues the decision in (§0, §2.3) — the scale is what lets one dial
		// serve it and the three that are already in their stored units. Two
		// copies of the clamp rule is how one dial's edge behaviour gets fixed and
		// the other's does not.
		const current = unit.display(this.cruiseParams[field]);
		let at = 0;
		for (let i = 1; i < values.length; i++) {
			if (Math.abs(values[i] - current) < Math.abs(values[at] - current))
				at = i;
		}
		const next = Math.min(values.length - 1, Math.max(0, at + step));
		this.cruiseParams = {
			...this.cruiseParams,
			[field]: unit.store(values[next]),
		};
	}

	/** `1` swings to port and `3` to starboard, matching the panel keys those
	 *  two are in the cockpit — left is left in both views. */
	private chaseOrbitInput(): number {
		// **Spelled out at the call site, not hoisted to a constant.** Sage
		// round 3 asked for these to be module constants, since the flight step
		// re-evaluates them every frame. They are here because
		// `tests/commands.test.ts` reads the pairing *out of the call site* —
		// which half of each axis is the negative term is the one thing
		// `main.ts` still decides alone, and swapping two ids there is a
		// working game that flies inverted. Hoisting turned four rows red for
		// exactly that reason. If it ever measures, the scanner moves with them.
		return this.axis("view.orbitPort", "view.orbitStarboard");
	}

	/**
	 * A signed axis, by the two commands its halves are — not by their keys.
	 *
	 * `this.keys` still holds **physical keys as they were pressed**, because
	 * #377's first ruling and #390's limit both depend on a release clearing
	 * the key it names, and a set of ids could not be cleared by a keyup that
	 * reports a different character. Only the question moved: `isHeld` asks the
	 * layout in force which keys fly this command, so a rebind reaches the ship
	 * rather than only the table.
	 */
	private axis(negative: CommandId, positive: CommandId): number {
		// **Two ids, not two lists of one.** The lists are the key-list era's
		// shape: a command could be reached by several keys, so an axis half
		// was several strings. The registry answers that now — `isHeld` walks
		// every trigger the command has — and every call site had collapsed to
		// a single-element array (sage round 5).
		return (this.held(positive) ? 1 : 0) - (this.held(negative) ? 1 : 0);
	}

	/**
	 * Is this command being flown right now?
	 *
	 * Three of `isHeld`'s four arguments are always these same fields, and the
	 * form was spelled out at eight sites — so every future change to how the
	 * held state is stored touched eight lines, and #390 is going to make one.
	 * A bound property rather than a method because `combat-rig.ts` is handed
	 * it as a predicate and `Array.some` takes it directly.
	 */
	private readonly held = (id: CommandId): boolean =>
		isHeld(this.bindings, id, this.keys.down, this.view);

	/** The nearest body of a kind, by centre distance — what picks the boot-time
	 *  target, so the panel names something reachable on frame one. */
	private nearestOfKind(kind: Body["kind"]): Body | null {
		let best: Body | null = null;
		let bestKm = Number.POSITIVE_INFINITY;
		for (const b of this.world.system.bodies) {
			if (b.kind !== kind) continue;
			const km = length(sub(b.pos, this.world.ship.pos));
			if (km < bestKm) {
				best = b;
				bestKm = km;
			}
		}
		return best;
	}

	/**
	 * What the speed law keys off: stars and planets only (§2.1).
	 *
	 * Rebuilt each frame from the live body list rather than cached, because the
	 * bodies move — the whole point of #6's clock — and a cached array of
	 * positions would be a second copy of the world going stale at orbital
	 * speed. The list is a handful of entries; the cost is nothing beside what
	 * the sub-step loop then does with it.
	 */
	private masses() {
		// Cached on the clock, not on the frame counter: body positions are
		// `f(seed, gameTime)` (#6 §7.3), so two calls at the same `gameTime` are
		// asking about the same world and the second is pure allocation. Both
		// callers — the cruise step and the ETA integrator — run inside one frame.
		if (this.massesAt !== this.world.gameTime || !this.massesCache) {
			this.massesCache = this.world.system.bodies
				.filter((b) => b.kind === "star" || b.kind === "planet")
				.map((b) => ({
					id: b.id,
					kind: b.kind,
					pos: { ...b.pos },
					radiusKm: b.radiusKm,
					vel: bodyVelocity(this.world.system, b.id, this.world.gameTime),
					accelerationBoundKms2: bodyAccelerationBound(this.world.system, b.id),
				}));
			this.massesAt = this.world.gameTime;
		}
		return this.massesCache;
	}

	private selectable(): Body[] {
		const known =
			this.commerceWorld.galaxies[this.world.system.record.galaxy]
				.fieldDiscoveries;
		const fields = fieldContactsAt(
			this.world.system,
			this.world.gameTime,
			known,
		);
		if (this.leg.selectableDiscoveries !== known) {
			this.leg.selectableCache = null;
			this.leg.selectableDiscoveries = known;
		}
		if (!this.leg.selectableCache) {
			const order = {
				station: 0,
				planet: 1,
				star: 2,
				moon: 3,
				ship: 4,
				relay: 5,
				// Contacts are appended after the sort and never reach the
				// comparator, but the map is indexed by the whole `BodyKind`, so a
				// kind missing here is a build error rather than a silent NaN.
				cargo: 6,
				wreck: 7,
				field: 8,
				rock: 9,
			} as const;
			this.leg.selectableCache = this.world.system.bodies
				.filter((b) => b.kind !== "moon")
				.sort(
					(a, b) => order[a.kind] - order[b.kind] || a.id.localeCompare(b.id),
				);
			this.leg.selectableCache.push(...this.contacts);
			this.leg.selectableCache.push(...fields);
		}
		return this.leg.selectableCache;
	}

	/**
	 * The ids `selectable()` holds — the one answer to "can this be targeted".
	 *
	 * Public because the Navigation list's central claim is that a row is a
	 * thing the game can select, and both halves of that pairing only exist in
	 * a browser. A probe that rebuilt the rule from `world.system.bodies` would
	 * be comparing two copies of the projection's own filter and binding
	 * neither to `cycleTarget` or `onSelectTarget`.
	 */
	selectableIds(): string[] {
		return this.selectable().map((body) => body.id);
	}

	cycleTarget(step: number) {
		if (this.cycleRockTarget()) return;
		const list = this.selectable();
		if (list.length === 0) return;
		const at = list.findIndex((b) => b.id === this.targetId);
		const next = (at + step + list.length * 2) % list.length;
		this.targetId = list[next].id;
	}

	/**
	 * Set the throttle directly, 0…1.
	 *
	 * Public because §3 makes deceleration **player-managed** — the throttle is
	 * the whole of the arrival skill — and a probe that cannot work it can only
	 * measure a ship flying into its target at full power. That is not a
	 * hypothetical: the first run of `probe-cruise.mjs` did exactly that and
	 * never arrived, because a station's speed is keyed to its *planet's*
	 * distance and stays in the thousands of km/s right up to the hull.
	 */
	setThrottle(value: number) {
		this.leg.throttle = Math.min(1, Math.max(0, value));
	}

	targetBody(): Body | null {
		if (!this.targetId) return null;
		return this.bodyFor(this.targetId);
	}

	/** Resolve through the same selection projection that exposes contacts. */
	private bodyFor(id: string): Body | null {
		if (isRockTargetId(id)) {
			const ref = this.rockRef(id);
			return ref ? rockContact(ref) : null;
		}
		return (
			this.world.system.byId.get(id) ??
			this.selectable().find((body) => body.id === id) ??
			null
		);
	}

	/** The selected target's current range in simulation kilometres, if any. */
	targetRange(): number | null {
		const target = this.targetBody();
		return target ? length(sub(target.pos, this.world.ship.pos)) : null;
	}

	/**
	 * The speed between the ship and the selected target, in km/s, or `null`
	 * with nothing selected.
	 *
	 * The same quantity `scoops` tests; `hud-and-scanner.md` §3 owns why it is
	 * this and not a range rate. Public because it is the figure a scoop is
	 * flown on (#324). Not `closingKms`: that name is taken on `Game` by the
	 * approach pose.
	 */
	targetRelativeKms(): number | null {
		const target = this.targetBody();
		if (!target) return null;
		return length(sub(this.world.ship.vel, this.targetVelocity()));
	}

	/**
	 * Whether this body is the selected target.
	 *
	 * One predicate, read by both canister draw loops, because they carry
	 * complementary conditions: if they stop being exact inverses a canister is
	 * drawn twice or not at all (sage #353).
	 */
	private isSelectedTarget(id: string): boolean {
		return id === this.targetId;
	}

	/**
	 * What to do next, in one phrase, or "" when there is nothing to say.
	 *
	 * Shown whenever normal flight cannot reasonably reach the selected target —
	 * which at the 2 km/s assist cap is anything past a few thousand kilometres,
	 * and is *most of a system*.
	 */
	private cruisePrompt(targetKm: number | null): string {
		// §8's window and its outcome outrank everything below (#187). The pilot
		// is committed for three seconds and then in another star system; a line
		// about the drive charge would be answering a question nobody asked.
		//
		// **The notice is what a refused key press has instead of silence.** A
		// jump key that sometimes does nothing is indistinguishable from one that
		// is not bound, and the MODE cell can only show a window that opened.
		if (charging(this.jumpCharge) || this.jumpNotice) return this.jumpNotice;
		if (this.comms.shipNote) return this.comms.shipNote;
		if (this.leg.spoolLeftS > 0) return "";
		if (this.leg.detour?.targetId === this.targetId)
			return `DETOUR AROUND ${this.bodyFor(this.leg.detour.bodyId)?.name ?? this.leg.detour.bodyId}`;
		if (this.leg.regime === "cruise") return "";
		// A failed entry or a computer let-go (#597): normal flight only, and
		// below the jump's window, the spool-up and a detour, because each of
		// those is a pilot already doing something else. Above them it hid the
		// detour line for as long as a far notice stood (sage round 1).
		if (this.leg.dockingNotice) return this.leg.dockingNotice.text;
		// **The same predicate the strip's tone reads.** As `chargeAu <= 0` this
		// and the strip disagreed on the frame after a starve-out: regeneration
		// lifts the raw value off zero immediately, so the prompt returned to
		// "press J to cruise" beside a cell still printing "0.0/12 AU".
		if (chargeReadsEmpty(this.chargeAu))
			return "no drive charge — wait for it to regenerate";
		// **A set course outranks the cruise hint, and that is a playtest
		// correction.** The jump line used to sit inside the `targetKm` branch
		// below, so it appeared only with a target selected *and* the ship
		// already within 7,200 km of it — and a ship arrives 1 AU out. The
		// principal set a course, flew forward, and saw nothing: the one prompt
		// for the mechanic this node exists to build was unreachable in practice.
		// Five sage rounds and 1,110 headless tests had not found it, because
		// none of them asks whether a player would ever see the line.
		//
		// It wins over the cruise prompt rather than sharing the row. **The
		// reason given here was that cruise stays discoverable without this
		// line, because the key legend along the bottom of the frame named
		// it** — and #381 S5 deleted that legend on the principal's ruling
		// (#369 D11: generated or deleted, and this argument moves with it).
		// What is left is the `Controls` tab, which names every key but only
		// once it is opened. So a pilot who sets a course before finding
		// cruise sees the jump line and not the cruise one until the course
		// is cleared or flown; that is a consequence of the ruling, stated
		// here rather than argued away.
		//
		// **This is the prompt only.** A *persistent* indication that a course is
		// set is #117's, and it is a real gap: today the set course appears in
		// the legacy HUD alone (`?legacy`), because `hud-and-scanner.md` §5 fixes
		// the floor strip at four cells and gives it no home. This line does not
		// stand in for that.
		const hop = this.nextHop();
		if (hop) {
			// **The same gate §8.3's course row reddens on.** The row carried the
			// tone and this line carried the sentence, and §5.2 said so — but
			// this line never asked `planJump`, so a tank too short for the next
			// hop painted a red row beside "press ` to jump to ANDIMA" and the
			// refusal arrived only after the key was pressed. That is #92's
			// `chargeReadsEmpty` defect exactly: two halves of one reading
			// disagreeing on the glass, and the fix is the same one — one
			// predicate, read by both.
			const decision = this.jumpDecision(hop);
			return decision.ok
				? jumpPrompt(this.bindings, hop.name)
				: jumpRefusalText(decision.refusal, hop.name);
		}
		// #408: a guided pilot is told which station and which key, where the
		// lines below would only say "a target" and "cruise".
		const firstDay = this.firstDayGlassPrompt();
		if (firstDay) return firstDay;
		if (targetKm === null) return targetPrompt(this.bindings);
		// An hour at the cap, which is 7,200 km. Below that the crawl is the
		// intended experience — #10 §3 bounds the drop radius by exactly this
		// argument — and above it the answer is always cruise.
		if (targetKm < 3600 * ASSIST_CAP_KMS) return "";
		return cruisePrompt(this.bindings);
	}

	/**
	 * The planet hosting the selected station, if the target is a station —
	 * #30's arrival rule reads it. This deliberately returns null for planets:
	 * the automatic detour contract belongs to station travel, not to every body
	 * with an orbital parent.
	 *
	 * `sim.ts` owns the rule; this is the handle's spelling of it, and it is
	 * public because `probe-arrival.mjs` asks the page the same question rather
	 * than keeping its own copy.
	 */
	targetParentId(): string | null {
		return this.targetId
			? stationHostIdOf(this.world.system, this.targetId)
			: null;
	}

	/** How fast the selected target is moving through sim space, km/s — the frame
	 *  the arrival is judged in. Zero when nothing is selected. */
	targetVelocity(): Vec3 {
		return this.targetId ? this.velocityOf(this.targetId) : v3();
	}

	/**
	 * How fast a **selectable** thing is moving, whether or not the world holds
	 * it.
	 *
	 * One place, because `bodyVelocity` **throws** on an id it cannot find —
	 * deliberately, since `sim.ts` reads a missing body as the two halves
	 * disagreeing about what is in the system — and #53 put something selectable
	 * outside `byId` for the first time. Two callers reach it: `targetVelocity`
	 * on every cruise frame, and `timeToBody` from the panel without cruising at
	 * all, so a guard written into only one of them left the other live.
	 */
	private velocityOf(id: string): Vec3 {
		const body = this.bodyFor(id);
		if (body && isDisplayContact(body)) return body.velocity;
		return bodyVelocity(this.world.system, id, this.world.gameTime);
	}

	/** What the player asks of the translation vents over the next `dt`
	 *  (#5's model, in `sim.ts`). The assist is a toggle and its state is
	 *  remembered through cruise, which does not honour it (#10 §1).
	 *
	 *  `demand` is the hands' (`pilotDemand`, #620) when the pilot flies, and
	 *  the lever's alone when the docking computer does. */
	private translation(
		dt: number,
		demand: LinearDemand,
	): NonNullable<HullControl["translation"]> {
		return { demand, assist: this.assist, frame: this.assistFrameMotion(dt) };
	}

	/**
	 * The frame the **player's** assist holds, and what the readout names it:
	 * the relay's inside `RELAY_FRAME_KM` of it while the relay or its tender
	 * is selected (#508 F2, and #515 for the tender, which parks at the wreck
	 * and rides its frame), and `localFrame`'s otherwise.
	 *
	 * **The player's and the raider's (#515).** `DuelPilot.frame` is one
	 * frame for the fight, so both caps are one speed — and a defender fought
	 * beside the relay in the station's frame while the pilot held the relay's
	 * measured 0.59 km/s apart at arrival and 2.39 km/s against the relay within
	 * five seconds. The canisters a kill drops still take `localFrame`: they
	 * pair it with `frameBodyId`, a body id, and the relay is not a body.
	 *
	 * The tender is selectable without the Long-Range Scanner (`stepTender`),
	 * so a tender selected beside the wreck holds this frame for an unfitted
	 * pilot. That pilot has already found the wreck by then; what it gives them
	 * is a fight they can stay in, not a reading of the relay.
	 */
	private assistFrame(): { vel: Vec3; label: string } {
		const { label, velocityAt } = this.assistFrameSource();
		return { vel: velocityAt(this.world.gameTime), label };
	}

	/** `assistFrame` across the next `dt`, which is what flight is stepped in
	 *  (#529): the frame accelerates, and the ship shares it. */
	private assistFrameMotion(dt: number): FrameMotion {
		return this.frameMotion(this.assistFrameSource().velocityAt, dt);
	}

	/**
	 * Which frame the assist holds, as a velocity at any game time.
	 *
	 * A function and not a vector because `FrameMotion` needs the **same**
	 * frame at both ends of a step: the choice between relay and body is made
	 * once, here, and a switch between steps then carries no velocity
	 * difference into the step it happens on (#529).
	 */
	private assistFrameSource(): {
		frameId: string;
		label: string;
		velocityAt: (gameTime: number) => Vec3;
	} {
		const fine = this.fineFrame();
		if (fine) return fine;
		const view = this.relayView;
		if (view && this.leg.proximityFrameBodyId === null) {
			const { pos } = this.relayNow(view);
			if (
				relayFrameHolds(
					this.relaySelected() || this.tenderSelected(),
					length(sub(pos, this.world.ship.pos)),
				)
			)
				return {
					frameId: RELAY_LOCAL_CARRIER_ID,
					label: "RELAY FRAME",
					velocityAt: (t) => this.relayVelocityAt(view, t),
				};
		}
		const field = this.frameField;
		const body = this.frameBody;
		return {
			frameId: field?.id ?? body?.id ?? this.world.system.contents.star.id,
			label: field
				? "FIELD FRAME"
				: body
					? `${body.kind.toUpperCase()} FRAME`
					: "STAR FRAME",
			velocityAt: this.localFrameSource(),
		};
	}

	/** A frame's velocity over the next `dt`, from one source at both ends. */
	private frameMotion(
		velocityAt: (gameTime: number) => Vec3,
		dt: number,
	): FrameMotion {
		const now = this.world.gameTime;
		return { start: velocityAt(now), end: velocityAt(now + dt) };
	}

	/** `localFrame` across the next `dt` (#529). */
	private localFrameMotion(dt: number): FrameMotion {
		return this.frameMotion(this.localFrameSource(), dt);
	}

	/**
	 * The velocity the assist treats as at rest — the nearest body's, if the ship
	 * is close enough to be *at* it, and the star's otherwise.
	 *
	 * The threshold is `NEAR_FAR_KM`, the reach of the near layer, and that is
	 * not a coincidence: inside it a body is drawn at 1:1 and is a place the ship
	 * is at rather than a light in the distance, which is exactly when its frame
	 * is the one the player is flying in.
	 *
	 * This is a **finding of the prototype**, not something #10 specified. Sim
	 * space is star-centred, so without it "throttle to zero" beside a station
	 * means stopping relative to the star while the station leaves at 30 km/s —
	 * measured in `probe-cruise.mjs`, which could not hold station after a
	 * perfectly good arrival. It binds #9: docking happens in this frame.
	 */
	private localFrame(): Vec3 {
		return this.localFrameSource()(this.world.gameTime);
	}

	/** `localFrame`'s body, fixed now, as a velocity at any game time. */
	private localFrameSource(): (gameTime: number) => Vec3 {
		const field = this.frameField;
		if (field) return (t) => fieldCentreVelocity(field, t);
		return this.bodyFrameSource(this.frameBody?.id ?? null);
	}

	/** A body's frame as a velocity at any game time, or the star's for
	 *  `null`. One copy for the player's frame and each canister's. */
	private bodyFrameSource(id: string | null): (gameTime: number) => Vec3 {
		return id ? (t) => bodyVelocity(this.world.system, id, t) : () => v3();
	}

	/** The nearby body's inertial frame makes station-keeping legible at idle. */
	private updateLocalFrameBody() {
		if (this.leg.proximityFrameBodyId) {
			const held = this.world.system.byId.get(this.leg.proximityFrameBodyId);
			if (held) {
				const surfaceKm =
					length(sub(held.pos, this.world.ship.pos)) - held.radiusKm;
				if (surfaceKm <= NEAR_FAR_KM) {
					this.setLocalFrame(held);
					return;
				}
			}
			this.leg.proximityFrameBodyId = null;
		}
		const body = this.nearestBody();
		this.setLocalFrame(
			body,
			nearestFieldPlan(
				this.world.system,
				this.world.ship.pos,
				this.world.gameTime,
				body ? length(sub(body.pos, this.world.ship.pos)) : NEAR_FAR_KM,
			),
		);
	}

	private setLocalFrame(body: Body | null, field: FieldPlan | null = null) {
		this.frameBody = body;
		this.frameField = field;
	}

	/** The nearest body within `NEAR_FAR_KM`, centre to ship, or `null`. */
	private nearestBody(): Body | null {
		let best: Body | null = null;
		let bestKm = NEAR_FAR_KM;
		for (const b of this.world.system.bodies) {
			const km = length(sub(b.pos, this.world.ship.pos));
			if (km < bestKm) {
				best = b;
				bestKm = km;
			}
		}
		return best;
	}

	/**
	 * Normal flight is displayed relative to the body whose frame assist uses.
	 * The inertial value remains visible as context: near a station it is mostly
	 * orbital drift, not an implication that an idle throttle is still burning.
	 */
	private velocityReadout() {
		if (this.leg.regime === "cruise")
			return {
				title: "CRUISE VELOCITY",
				speed: `${(this.leg.cruiseSpeedKms / C_KMS).toFixed(2)} c`,
				context: "NOSE-LOCKED CRUISE",
			};
		// The frame the assist holds, so the readout and the idle throttle
		// agree about what "at rest" means.
		const frame = this.assistFrame();
		const relativeKms = length(sub(this.world.ship.vel, frame.vel));
		const inertialKms = length(this.world.ship.vel);
		return {
			title: "REL. VELOCITY",
			speed: `${relativeKms.toFixed(3)} km/s`,
			context: `${frame.label} · INERTIAL ${inertialKms.toFixed(0)} km/s`,
		};
	}

	/** The nose, as a sim-space unit vector. In cruise this *is* the direction of
	 *  travel (§1). */
	private nose() {
		return forwardOf(this.orientation);
	}

	/** The weapon ray. In the cockpit, the sightline through the central
	 *  reticle — `nose()`'s arithmetic against the camera's rotation rather
	 *  than the ship's. In chase the gun is bolted to the hull (#607 D1): the
	 *  ship's nose, so orbiting the camera does not turn it. */
	private weaponAim() {
		return this.weaponRay().aim;
	}

	/** Where a shot is resolved from: the cockpit eye, or in chase the ship,
	 *  not the camera 140 m behind it (#607 D1). */
	private weaponOrigin() {
		return this.weaponRay().origin;
	}

	private weaponRay() {
		return weaponRay(
			this.view,
			{ pos: this.world.ship.pos, nose: this.nose() },
			{ pos: this.cameraPos(), forward: forwardOf(this.cameraRotation()) },
		);
	}

	private drawChaseMiningBeam(
		ctx: CanvasRenderingContext2D,
		w: number,
		h: number,
		beam: NonNullable<Game["miningBeam"]>,
	) {
		const strokes = mountBeamStrokes(
			this.miningBeamSegments(beam),
			this.cameraPos(),
			this.cameraRotation(),
			(this.nearCamera.fov * Math.PI) / 180,
			this.nearCamera.aspect,
			this.world.gameTime,
		);
		ctx.save();
		ctx.globalCompositeOperation = "lighter";
		ctx.lineCap = "round";
		for (const stroke of strokes) {
			ctx.strokeStyle =
				stroke.layer === "glow"
					? `rgba(255, 140, 40, ${stroke.alpha})`
					: `rgba(255, 210, 120, ${stroke.alpha})`;
			ctx.lineWidth = stroke.widthPx;
			ctx.beginPath();
			ctx.moveTo(stroke.from.x * w, stroke.from.y * h);
			ctx.lineTo(stroke.to.x * w, stroke.to.y * h);
			ctx.stroke();
		}
		this.chaseMiningRender = strokes.filter((s) => s.layer === "core").length;
		ctx.restore();
	}

	private glassFiredIndices() {
		return glassTracerIndices(
			this.flownHull,
			this.commander.loadout,
			this.leg.firedMuzzleIndices,
		);
	}

	private playerBeamPx(w: number, h: number, fired = this.glassFiredIndices()) {
		const mounts = shipMuzzlesKm(
			this.flownHull,
			HULL_SPECS[this.flownHull].variant,
		);
		const indices = mounts.flatMap((_, i) => (fired.includes(i) ? [i] : []));
		const muzzles = muzzlesWorld(
			this.world.ship.pos,
			this.orientation,
			indices.map((i) => mounts[i]),
		);
		const camPos = this.cameraPos();
		const camRot = this.cameraRotation();
		const fovYRad = (this.nearCamera.fov * Math.PI) / 180;
		const px = (m: { ndcX: number; ndcY: number }) => ndcToPx(m, w, h);
		const out: (TracerSegment & { muzzleIndex: number })[] = [];
		for (const [i, [a, b]] of beamSegments(
			muzzles,
			this.beamAim(),
			PLAYER_LASER_RANGE_KM,
		).entries()) {
			const seg = projectSegment(
				a,
				b,
				camPos,
				camRot,
				fovYRad,
				this.nearCamera.aspect,
			);
			if (seg)
				out.push({ muzzleIndex: indices[i], from: px(seg[0]), to: px(seg[1]) });
		}
		return out;
	}

	private playerBeamFrame(fired = this.glassFiredIndices()) {
		const frame = this.playerBeamPx(1, 1, fired);
		const spec = HULL_SPECS[this.flownHull];
		if (seatSeesHull(this.view, spec)) return frame;
		return fromGlassPorts(frame, spec.hardpoints);
	}

	/** Where the gimballed beam points (#324): the boresight turned toward the
	 *  selected target within the gimbal's cone. */
	private beamAim(): Vec3 {
		const bore = this.weaponAim();
		// **Clamped at every read, not only when stepped.** The gimbal steps at
		// the frame's start, and the attitude can change later in the same frame;
		// a stored beam read after that could point outside the new cone. The
		// duel-hud probe turned the ship a quarter turn between step and render
		// and still saw ON TARGET.
		return this.leg.gunAim
			? clampToCone(this.leg.gunAim, bore, GIMBAL_CONE_RAD)
			: bore;
	}

	/** One step of the gimbal toward the selected target, before the shot. */
	private stepGunGimbal(dt: number) {
		const bore = this.weaponAim();
		const target = this.gunTarget() ? this.targetBody() : null;
		const targetDir = target
			? directionTo(this.weaponOrigin(), target.pos)
			: null;
		this.leg.gunAim = stepGimbal(this.leg.gunAim ?? bore, bore, targetDir, dt);
	}

	/** The ship's up-vector in sim space — what `docking.md` §3's roll match is
	 *  measured against, and the second half of an attitude the flight model
	 *  deliberately does not hold (`sim.ts` keeps positions, not orientation). */
	private shipUp() {
		const u = new THREE.Vector3(0, 1, 0).applyQuaternion(this.orientation);
		return v3(u.x, u.y, u.z);
	}

	/**
	 * One station's velocity, sim space — the frame §1 states every tolerance in.
	 *
	 * A one-line pass through to `bodyVelocity`, and it is public because a
	 * probe placing a ship beside a station has to place it *co-moving*: at 1 AU
	 * the station is carried at ~30 km/s, so a ship parked at zero sim velocity
	 * is closing at three hundred times the gate before it has done anything.
	 */
	stationVelocity(id: string): Vec3 {
		return bodyVelocity(this.world.system, id, this.world.gameTime);
	}

	/** §6's state for one station, created on first contact. */
	dockingStateOf(id: string): DockingState {
		const held = this.dockingStates.get(id);
		if (held) return held;
		const fresh = newDockingState();
		this.dockingStates.set(id, fresh);
		return fresh;
	}

	/**
	 * The aperture frame for one station, at this frame's clock.
	 *
	 * Composed from `stationPose` in sim, which is where §4.1 puts the phase —
	 * nothing here reads an `Object3D`, and the renderer mirrors the same call.
	 */
	apertureFrameOf(id: string): ApertureFrame {
		// The sim's builder, so the frame a crossing is checked in and the frame
		// the station's proxy is posed in are one call (node #663).
		return stationApertureFrame(this.world.system, id, this.world.gameTime);
	}

	/**
	 * The berth catalogue for one station (§13).
	 *
	 * Through `interiorOfStation` rather than a second `stationInterior` call,
	 * so the renderer, the protocol and the traversal read one catalogue at one
	 * seed — a second lookup with a different seed is an outpost whose drawn
	 * berth is on the other wall from the one the ship parks in.
	 */
	interiorOf(id: string): StationInterior {
		// **Memoised, because the protocol tick reads it for every station every
		// frame and the docked tick reads it 60 times a second.**
		// `stationInterior` maps `ROLE_BERTHS` into up to eight fresh `Berth`
		// records with two offsets each; the argument it replaced was a map
		// lookup, and the line two below it already treats one map write per
		// station per frame as a cost worth avoiding.
		//
		// **System-scoped, and cleared on a jump.** The catalogue is a pure
		// function of the station's type, its geometry and its `berthSeed`, so
		// it never goes stale *within* a system — this comment used to say a
		// `Game` holds one system for its whole life and that a build adding a
		// jump owed the map a clear. #187 is that build, and `performJump`
		// clears it beside the other per-system state.
		const cached = this.interiors.get(id);
		if (cached) return cached;
		const built = interiorOfStation(stationOf(this.world.system, id));
		this.interiors.set(id, built);
		return built;
	}

	private readonly interiors = new Map<string, StationInterior>();

	/** How long the traversal in progress takes, seconds, or `null` when none
	 *  is (§13.3). On the page because the duration is priced on the *route* —
	 *  a caller scaling by a constant is scaling by the wrong one for any berth
	 *  but the shortest. */
	get dockTraversalSeconds(): number | null {
		return this.dock.law?.durationS ?? null;
	}

	/** The berth ids one station offers (§13.2), so a probe asks the sim which
	 *  berths exist rather than rebuilding a catalogue of its own. */
	berthIdsOfStation(id: string): string[] {
		return this.interiorOf(id).berths.map((berth) => berth.id);
	}

	/**
	 * The ship relative to one station, **in the station's frame** (§1).
	 *
	 * The single conversion every caller in this file makes. Sim space is
	 * star-centred and a station on a 1 AU orbit is carried at ~30 km/s, so a
	 * check evaluated on raw sim velocities describes a different game — which
	 * is `probe-cruise.mjs`'s finding turned into one function.
	 */
	entryPoseOf(
		id: string,
		pos = this.world.ship.pos,
		vel = this.world.ship.vel,
	): EntryPose {
		const body = this.world.system.byId.get(id);
		if (!body) throw new Error(`station ${id} has no placed body`);
		return {
			rel: sub(pos, body.pos),
			vRel: sub(vel, bodyVelocity(this.world.system, id, this.world.gameTime)),
			nose: this.nose(),
			up: this.shipUp(),
		};
	}

	/** Every station in the system, nearest first — what a clearance request and
	 *  the computer both need, and neither should scan for itself. */
	private stationsByRange(): { id: string; km: number }[] {
		return this.world.system.contents.stations
			.map((s) => {
				const body = this.world.system.byId.get(s.id);
				return {
					id: s.id,
					km: body
						? length(sub(body.pos, this.world.ship.pos))
						: Number.POSITIVE_INFINITY,
				};
			})
			.sort((a, b) => a.km - b.km);
	}

	/**
	 * §6's request, against the selected station or the nearest one.
	 *
	 * Selection first, because §6 says "when a station is the selected target" —
	 * falling back to the nearest is a convenience for a player who has not
	 * selected anything, and it can only reach a station that is already inside
	 * `VICINITY_KM`, so it grants nothing selection would not have.
	 */
	requestDockingClearance(): { id: string | null; state: DockingState | null } {
		const stations = this.stationsByRange();
		const selected = stations.find((s) => s.id === this.targetId);
		const chosen = selected ?? stations[0];
		if (!chosen || chosen.km > VICINITY_KM) return { id: null, state: null };
		const { state, line } = this.askForClearance(chosen);
		if (line)
			this.comms.stationSays(
				this.stationParty(chosen.id),
				COMMS_LINES[line].text,
			);
		return { id: chosen.id, state };
	}

	private askForClearance(chosen: { id: string; km: number }) {
		const prev = this.dockingStateOf(chosen.id);
		const next = requestClearance(prev, {
			gameTime: this.world.gameTime,
			rangeKm: chosen.km,
			// §13.2: a grant reserves a berth, so the protocol needs the catalogue
			// and the envelope it has to fit.
			interior: this.interiorOf(chosen.id),
			hull: this.flownEnvelope,
			// §6.1: the same live Traffic occupancy map the route projector fills.
			occupied: this.occupiedAt(chosen.id),
			// #13 §5.1.1's shipyard scan. The predicate behind it is #8's and
			// unbuilt, so nothing fails one yet — the *moment* is what this node
			// owes, and it is here.
			scanFails: false,
			// #366: the station saw an offence, or it is a shipyard and the pilot
			// is Wanted. Read per request rather than latched into the state, so
			// H5's exit — heat decaying below Wanted — reopens the berth on the
			// next request with nothing to time out first.
			refusedByLaw: this.refusedByLaw(chosen.id),
			// Node #491: a raider outpost's berths admit nobody until it has a
			// market to dock into, and it says so as its own reason.
			closed: this.berthClosed(chosen.id),
			sessionHere:
				this.dock.stationId === chosen.id && this.dock.phase !== "flying",
		});
		this.dockingStates.set(chosen.id, next);
		// A request starts an approach, so the last one's notice is done (#597).
		this.leg.dockingNotice = null;
		// Station control answers (#546): on a change of answer only, because
		// the docking computer asks again and again.
		const answer = clearanceTone(prev.clearance, next.clearance);
		if (answer) this.consoleNotify(answer);
		// And says it (#600), on the same changes of answer.
		const line = clearanceLine(prev.clearance, next.clearance);
		if (line) this.sayComms(line, chosen.id);
		if (next.clearance.kind === "queued")
			this.openPlayerTrafficEvent(
				chosen.id,
				"clearance",
				this.world.gameTime,
				undefined,
				this.flownEnvelope,
			);
		else this.closePlayerTrafficEvent(chosen.id, "clearance");
		return { state: next, line };
	}

	/**
	 * §3's director state for the station the pilot is working, or `null`.
	 *
	 * §3 says the on-glass director "retains the selected target after
	 * Navigation chooses it", and becomes a docking director "for a local
	 * station" — so the selected target wins when it is a station, and the
	 * nearest station is the fallback.
	 *
	 * `directorEngaged` decides whether there is anything to direct: an approach
	 * range **and** an engaged §6 protocol, rather than §6's ten-thousand
	 * kilometre clearance range. The first build gated on the latter and put a
	 * funnel on glass through most of in-system flight, which is the wall of
	 * labels §1 refuses.
	 */
	directorState(): DirectorState | null {
		// **Range-gated before the director is built.** Normal flight is mostly
		// out of §6's vicinity and this runs every frame for a HUD element that
		// then paints nothing, so the cheap test comes first: `entryPoseOf` is one
		// subtraction pair, where `dockingDirector` behind it is an aperture
		// frame, a station pose and a full six-row entry evaluation. The
		// selected-target branch below would otherwise pay all of it twice.
		const of = (id: string) => {
			const pose = this.entryPoseOf(id);
			// The cheap test first: this runs every frame, and `dockingDirector`
			// behind it is an aperture frame, a station pose, a full six-row entry
			// evaluation and a corridor. The selected-target branch would otherwise
			// pay all of it twice.
			if (length(pose.rel) > DIRECTOR_RANGE_KM) return null;
			const body = this.world.system.byId.get(id);
			if (!body) return null;
			const director = dockingDirector({
				stationId: id,
				stationPos: body.pos,
				frame: this.apertureFrameOf(id),
				pose,
				state: this.dockingStateOf(id),
				gameTime: this.world.gameTime,
				refusedByLaw: this.refusedByLaw(id),
				closed: this.berthClosed(id),
				// #521: the turn a crossing would be judged on now, so the wait on
				// the glass and the bounce at the plane cannot disagree. The grant
				// test here only saves the Traffic query; `dockingDirector` owns the
				// rule that a wait shows under a live grant and no block.
				laneWait: grantLive(this.dockingStateOf(id), this.world.gameTime)
					? this.trafficLaneWait(id, this.arrivalReadyAt(id), "arrival")
					: null,
			});
			return directorEngaged(director) ? director : null;
		};
		// The selected station wins **only while it is local**. Selecting one
		// across the system and flying to another is the ordinary case, and a
		// selection-only rule left the pilot two kilometres off a slot with no
		// director at all — the one place §3 says it becomes a docking director.
		if (
			this.targetId &&
			this.world.system.contents.stations.some((s) => s.id === this.targetId)
		) {
			const selected = of(this.targetId);
			if (selected) return selected;
		}
		const nearest = this.stationsByRange()[0]?.id;
		return nearest ? of(nearest) : null;
	}

	/**
	 * One station's name, or a throw.
	 *
	 * **No `?? id` fallback**, which is what both call sites had: a lookup that
	 * misses would then paint `station-trade` on a shield and report it through
	 * the snapshot, and every ink row — which asks only whether a shield was
	 * drawn — would stay green over a station wearing its lookup key. A station
	 * absent from its own system's contents is the generator and the placement
	 * having disagreed, which is what `stationOf` throws on.
	 */
	private nameOfStation(id: string): string {
		const station = this.world.system.contents.stations.find(
			(s) => s.id === id,
		);
		if (!station) throw new Error(`station ${id} is not in the contents`);
		return station.name;
	}

	/**
	 * Everything a probe needs to judge a docking approach, in one read.
	 *
	 * One call rather than a handful of exposed fields, because §9.2's probes
	 * assert on *relationships* — a bounce that damaged the ship and left it
	 * alive, a crossing refused for containment rather than for an angle — and
	 * sampling those across several page evaluations lets the world move between
	 * them. The numbers are the renderer's own, not a probe's copy of the rules.
	 */
	dockingSnapshot(id?: string): DockingSnapshot | null {
		const target = id ?? this.stationsByRange()[0]?.id;
		if (!target) return null;
		const state = this.dockingStateOf(target);
		const frame = this.apertureFrameOf(target);
		const pose = this.entryPoseOf(target);
		// One lookup for the three fields that need it. This runs per frame on
		// the probe tier — `probe-dock-arrival.mjs` calls it inside a loop of
		// several thousand simulated frames — and `stationOf` walks the contents.
		const station = stationOf(this.world.system, target);
		const interior = this.interiorOf(target);
		// The berth this ship holds **at this station** — `null` at any other,
		// which is what keeps the three fields below from asking one station's
		// catalogue for another station's address.
		const heldBerth = this.heldBerthAt(target, state.berthId);
		const full = this.flownFullCondition();
		return {
			stationId: target,
			rangeKm: length(pose.rel),
			/** `|v_rel|` in the station's frame — the scalar check 6 reads. */
			closingKms: length(pose.vRel),
			/** Which body the assist is treating as at rest. A docking approach
			 *  that is holding the wrong one is closing at that body's orbital
			 *  speed while the throttle says zero, which is §1's whole warning. */
			frameBodyId: this.frameBody?.id ?? null,
			throttle: this.leg.throttle,
			offAxisKm: offAxisKm(frame, pose.rel),
			axialKm: dot(pose.rel, frame.axis),
			planeKm: frame.planeKm,
			apertureKind: frame.aperture.kind,
			apertureWidthKm: frame.aperture.widthKm,
			apertureHeightKm: frame.aperture.heightKm,
			phaseRad: frame.phaseRad,
			axis: frame.axis,
			// The rolled aperture basis, so a probe building an off-centre or
			// mis-rolled approach measures against the renderer's convention
			// rather than deriving its own — a probe with its own copy of a rule
			// goes falsely red the day the rule changes.
			basis: slotBasis(frame),
			// The **unrolled** reference direction — `slotBasis` at phase zero.
			// A probe needing a lateral offset that does not rotate with the slot
			// was seeding its own perpendicular from a world axis, which is a
			// third spelling of a convention `docking.ts` already owns.
			reference: slotBasis({ ...frame, phaseRad: 0 }).across,
			spinRpm: station.spinRpm,
			clearance: state.clearance,
			grantLive: grantLive(state, this.world.gameTime),
			hostile: state.hostile,
			...this.dockingComputer.snapshot(),
			dockedAt: this.dockedAt,
			// **§12.3's third row, on the page.** Obligation 8's checkable half
			// is that the three exempt states are *distinguishable* from ordinary
			// flight and exposed as such — this is that exposure, and #75 is what
			// reads it.
			dockPhase: this.dock.phase,
			// §13's reservation, on the page: which berth the grant holds and
			// where the ship parks in it. A probe reading `berthId` against
			// `berthAxialKm` is reading the reservation the sim placed the ship
			// by rather than re-deriving a catalogue of its own.
			// **All three read one source and one catalogue.** `berthId` fell back
			// to the protocol state while the other two read the session's, so a
			// probe comparing them was comparing two different berths — and
			// `berthOf` throws on an address the target's catalogue does not
			// have, so a snapshot of a *different* station while docked
			// (`overhead-near` against a refinery) aborted the run rather than
			// answering.
			berthId: heldBerth,
			berthAxialKm: heldBerth
				? berthCentre(berthOf(interior, heldBerth)).axial
				: null,
			berthUp: heldBerth
				? recomposeDirection(
						frame,
						berthOf(interior, heldBerth).normal,
						frame.phaseRad,
					)
				: null,
			// E9's generated name, read off the page rather than re-derived by a
			// probe: a probe with its own copy of a rule goes falsely red the day
			// the rule changes.
			stationName: this.nameOfStation(target),
			condition: this.condition,
			alive: isAlive(this.condition),
			// The full head-on pool and the full condition, so a probe asserting
			// §2.1's quarter-pool bound — and resetting to full before it — reads
			// both off the page instead of restating the shield and hull figures.
			poolMax: headOnPool(full),
			conditionFull: full,
			lastEntry: this.lastEntry,
			notice: this.leg.dockingNotice,
		};
	}

	/** §7's toggle. Refused without the equipment, and it never bypasses a
	 *  check — `dockingComputerStep` refuses the same conditions a pilot fails. */
	toggleDockingComputer() {
		if (!this.hasDockingComputer) {
			this.leg.scoop = {
				text: NO_DOCKING_COMPUTER_TEXT,
				left: SCOOP_NOTICE_S,
				accepted: false,
				canisterId: null,
			};
			return;
		}
		if (!this.dockingComputer.engaged) {
			this.engageDockingComputer();
			return;
		}
		this.cancelComputerApproach({ idle: true });
	}

	/** Leaving the director's range of the station a notice is about ends it. */
	private stepDockingNoticeRange() {
		const notice = this.leg.dockingNotice;
		if (!notice) return;
		const body = this.world.system.byId.get(notice.stationId);
		this.leg.dockingNotice = stepDockingNotice(
			notice,
			body
				? length(sub(body.pos, this.world.ship.pos))
				: Number.POSITIVE_INFINITY,
		);
	}

	/** Every engage: a new approach, so the last one's notice no longer applies
	 *  (#597) — the same pairing `DockingComputer.engage` keeps for its refusal. */
	private engageDockingComputer() {
		this.dockingComputer.engage();
		this.leg.dockingNotice = null;
	}

	/**
	 * Stop the computer and drop the arrival turn it was holding. Every
	 * disengage but two goes through here; the dock that ends a flight and the
	 * flight-session teardown call `disengage()` alone, because neither drops a
	 * lane request (#596).
	 */
	private cancelComputerApproach(how?: DisengageHow) {
		this.dockingComputer.disengage(how);
		this.clearPlayerArrivalLaneRequests();
	}

	/** A cancelled computer approach must not keep an invisible arrival turn. */
	private clearPlayerArrivalLaneRequests() {
		// **Only the turns no pilot owns (#521).** A turn under a live grant
		// inside director range is the pilot's own now, hand-flown or not, and
		// it is on the glass — so the computer letting go must not send the
		// pilot to the back of the lane.
		for (const [stationId, request] of this.playerLaneRequests)
			if (request.movement === "arrival" && !this.ownsArrivalTurn(stationId))
				this.playerLaneRequests.delete(stationId);
	}

	/**
	 * Whether the pilot owns an arrival turn at a station (#521): flying, a
	 * live grant there, and inside the director's range. The computer used to
	 * be the only thing that registered a turn, so a hand-flown ship was asked
	 * as of *now* on every frame and any carrier that queued after it went
	 * first — its wait could be overrun without limit. The principal ruled
	 * that the pilot keeps the turn either way.
	 */
	private ownsArrivalTurn(stationId: string): boolean {
		return (
			this.dock.phase === "flying" &&
			grantLive(this.dockingStateOf(stationId), this.world.gameTime) &&
			length(this.entryPoseOf(stationId).rel) <= DIRECTOR_RANGE_KM
		);
	}

	/**
	 * Register the arrival turn a pilot owns, keeping its first stamp, and
	 * drop one the pilot no longer holds — a lapsed grant, or a ship that left
	 * the director's range. A launch request is the held launch's and is
	 * never touched here.
	 */
	private stepArrivalTurns() {
		this.clearPlayerArrivalLaneRequests();
		for (const [stationId, state] of this.dockingStates) {
			if (!state.berthId || this.playerLaneRequests.has(stationId)) continue;
			if (this.ownsArrivalTurn(stationId))
				this.playerLaneRequests.set(stationId, {
					readyAt: this.world.gameTime,
					movement: "arrival",
				});
		}
	}

	/**
	 * The clock's effect on every §6 protocol state: grants expire, hostility
	 * decays, a queued ship is promoted.
	 *
	 * **Split out of `stepDocking` because it has to run on the docked path
	 * too.** §12's three states return from `step` before the flight tail, and
	 * the first build of that branch left this behind with it — so a ship that
	 * sat docked for twenty minutes came out with a grant that had never
	 * expired and a station whose hostility had never decayed, while #10's
	 * clock ran the whole time. The rule is the one obligation 4 states for the
	 * world: the clock advances, and everything driven by it advances with it.
	 */
	private stepDockingProtocol() {
		for (const [id, state] of this.dockingStates) {
			const next = tickDocking(state, this.world.gameTime, {
				interior: this.interiorOf(id),
				hull: this.flownEnvelope,
				occupied: this.occupiedAt(id),
				sessionHere: this.dock.stationId === id && this.dock.phase !== "flying",
			});
			if (state.clearance.kind === "queued" && next.clearance.kind !== "queued")
				this.closePlayerTrafficEvent(id, "clearance");
			// `tickDocking` returns the same reference when nothing fired, which is
			// most frames of most stations. Writing it back anyway is a map write
			// per station per frame for a value that did not change.
			if (next !== state) this.dockingStates.set(id, next);
		}
	}

	/**
	 * The docking half of one simulation step: the clock's effect on every
	 * protocol state, then the crossing test against the nearest station.
	 *
	 * **The crossing is the step's, not found here** (node #663). `stepWorld`
	 * watched every plane in reach from the pose *before* the flight step —
	 * a crossing is a property of the pair of frames rather than of either one,
	 * and sampling the nearer frame makes every tolerance a function of the
	 * frame rate — and handed back the crossing only if it came before any
	 * impact (`collision.md` §4.2). A second search here could disagree with
	 * it once a sweep had moved the ship's end, so there is none.
	 */
	private stepDocking(plane: WorldPlane | null) {
		this.stepDockingProtocol();
		this.stepArrivalTurns();

		// **The one-way latch is gone, and so is the block that cleared it.**
		// #68 shipped an anti-latch here — a range test that dropped `dockedAt`
		// once the ship drifted `UNDOCK_CLEAR_KM` clear — because docking set a
		// flag nobody ever cleared and leaving was not designed. §12.2 designs
		// it: a launch is a scripted traversal that ends by releasing the ship
		// outside the plane, so the state ends deliberately rather than by the
		// ship wandering out of a radius.

		// **At most one crossing is resolved per step: the earliest.** A ship
		// cannot dock at two stations at once, and `stepWorld` picks the
		// crossing that came first in the step. A ship in any of §12.3's three
		// exempt states does not re-cross its own plane — `step` does not reach
		// this at all while it is in one, and `advanceNormalFlight` watches no
		// plane of the station the session names.
		if (plane)
			this.resolveCrossing(plane.stationId, plane.frame, plane.crossing);
	}

	/** One crossing, applied: the outcome, the ship, and the session state that
	 *  follows from it. Split from the tick loop above because this is the half
	 *  that grows — the pilot's notice (#597) and #8's pools both land here. */
	private resolveCrossing(
		id: string,
		frame: ApertureFrame,
		crossing: EntryPose,
	) {
		const arrivalRequest = this.playerLaneRequests.get(id);
		const outcome = attemptEntry({
			frame,
			pose: crossing,
			state: this.dockingStateOf(id),
			gameTime: this.world.gameTime,
			laneAvailable: this.playerWinsTrafficLane(
				id,
				this.arrivalReadyAt(id),
				"arrival",
			),
			// The crossing is refused for the same reason a request would be, and
			// through check 1 rather than as a missing grant: a pilot cleared
			// before the offence did not barge, and must not be given the flip's
			// cooldown for someone else's act.
			refusedByLaw: this.refusedByLaw(id),
			closed: this.berthClosed(id),
		});
		// A dock spends the turn; a bounce keeps it, so a pilot turned back at
		// the plane is not sent to the back of the lane as well (#521).
		if (outcome.docked && arrivalRequest?.movement === "arrival")
			this.playerLaneRequests.delete(id);
		this.dockingStates.set(id, outcome.state);
		this.lastEntry = outcome;
		this.leg.dockingNotice = entryNotice(outcome, {
			stationId: id,
			rangeKm: length(crossing.rel),
		});
		// Whatever happens next, the ship ends up in the station's frame or
		// bouncing out of it, so the velocity is wanted either way.
		const stationVel = this.stationVelocity(id);
		// A dock and a bounce are both reasons to stop flying the approach —
		// **and the throttle is part of the approach.** Clearing the engaged flag
		// alone was the first version: `stepDockingComputer` had written the
		// throttle on the same frame, so the next step hand-flew with a throttle
		// nobody set and the assist accelerated a docked ship along its nose,
		// through the station it had just docked at.
		this.dockingComputer.disengage();
		this.leg.throttle = 0;

		if (outcome.docked) {
			const station = this.world.system.contents.stations.find(
				(candidate) => candidate.id === id,
			);
			// **Loud, not silent.** `if (station)` made a docked id missing from
			// the roster a no-op, so §9.10's docking write would vanish with
			// nothing said — and the reservation lookup below already refuses
			// the analogous case out loud rather than papering over it.
			if (!station)
				throw new Error(
					`docked at ${id}, which is not in this system's roster`,
				);
			this.commerceWorld = observeDocking(
				this.commerceWorld,
				this.world.system.record.galaxy,
				this.stationKey(station),
				this.world.gameTime,
				station.type === "refinery",
			);
			// **E2: crossing the plane hands the ship over.** The skill test
			// ended here, so from this instant the ship is on rails and nothing
			// can fail — the arrival is a position law, and `stepDockedWorld`
			// places the ship every frame until it parks.
			const interior = this.interiorOf(id);
			// The berth the grant reserved (§13.2). A dock with no reservation is
			// the protocol and the crossing having disagreed, not a case to paper
			// over with a default berth — `attemptEntry` cannot return `docked`
			// without a live grant, and a live grant carries a berth.
			const reserved = outcome.state.berthId;
			if (!reserved) throw new Error(`docked at ${id} with no berth reserved`);
			// A dock ends §8's window: the ship is parked inside a station on a
			// berth reservation, which is not a place to jump from (#187). The
			// charge is cancelled rather than frozen, because a frozen one would
			// resume on launch with a notice from before the dock.
			this.cancelJumpCharge("docked");
			this.missileCombat.reset();
			// A dock ends any encounter: a station is not a place a raider follows.
			this.leg.encounter = null;
			this.leg.encounterView = null;
			this.leg.raiderFiring = false;
			this.dock = enterArrival(
				id,
				frame,
				interior,
				berthOf(interior, reserved),
				crossing.rel,
				{ nose: crossing.nose, up: crossing.up },
				this.world.gameTime,
			);
			this.openPlayerTrafficEvent(id, "lane", this.world.gameTime, "arrival");
			// Approach control's welcome as the arrival begins (#600).
			this.sayComms("welcome", id);
			this.world.ship.vel = stationVel;
			// #183 D7: the dock banks what the flight earned, and the station's
			// first dock. **Before the flush below**, which writes `lastDocked`
			// — the record a death restores. Banked after it, the credit would
			// ride only on the next write.
			this.bankLadders(this.stationKey(stationOf(this.world.system, id)), id);
			// D4's unconditional dock flush, and the one that lays down #89's
			// `lastDocked` checkpoint — the record a non-permadeath death
			// restores.
			//
			// **After `enterArrival`, not before it.** It fired at the plane
			// crossing for a round, where the dock session did not yet name a
			// station: both records then carried `dockedAt: null` and a
			// `flight.pos` in the mouth with inward velocity, so a death restore
			// would have taken the in-flight arm and put the ship at the
			// aperture with no grant — which by #9's protocol is a hostile
			// station on load. From this line the arrival is on rails and cannot
			// fail, so the write still cannot record a dock that did not happen.
			this.saveDirty();
			this.saveFlush("dock");
			return;
		}
		// §2.0: repelled, damaged, and left outside — never inside the station.
		// The pool is the side facing the station: `crossing.rel` is the ship from
		// the station's centre, so the station lies along its negation. A nose-first
		// entry meets it on the fore shield. Through `takeDamage`, so the clip
		// cancels a jump charge (#187) and a cruise spool-up alike.
		const body = this.world.system.byId.get(id);
		this.takeDamage(
			outcome.damage,
			sideStruck(crossing.nose, scale(crossing.rel, -1)),
			// Not "hull damage": a clip at the gate stays inside the fore shield.
			"struck the station",
			{ kind: "docking", name: body?.name ?? "the station" },
		);
		if (body && outcome.repelled) {
			this.world.ship.pos = add(body.pos, outcome.repelled.rel);
			this.world.ship.vel = add(stationVel, outcome.repelled.vRel);
		}
	}

	/**
	 * One frame of an arrival, a parked ship or a launch.
	 *
	 * The placement is written into the ship — position, velocity **and
	 * attitude** — because the traversal owns all three: E2's scripted path is
	 * not a path the player is flying, and an orientation left where the
	 * crossing put it would have the ship sliding down the throat sideways.
	 */
	private stepDockPhase(dt: number) {
		const wasAt = this.dock.stationId;
		const wasLaunching = this.dock.phase === "launching";
		const wasArriving = this.dock.phase === "arriving";
		const out = stepDockedWorld(
			this.world,
			this.dock,
			dt,
			this.dock.stationId ? this.interiorOf(this.dock.stationId) : undefined,
		);
		this.advanceShipmentClock();
		this.dock = out.session;
		this.stepShipmentClues();
		this.stepShipmentHandoff();
		// **§13.2's release, at the one moment the receipt names**: the outward
		// aperture crossing, which is where the launch law ends. Held through
		// arrival, docking and the launch itself, so a ship that sat docked for
		// twenty minutes never lost its berth to a lapsed grant.
		if (wasLaunching && this.dock.phase === "flying" && wasAt) {
			const state = this.dockingStates.get(wasAt);
			if (state) this.dockingStates.set(wasAt, releaseBerth(state));
			// #556 D10: a hull no berth could take is delivered here, at the
			// crossing that ends the launch — the ship flew out as the old one.
			if (this.hullOnLaunch) {
				this.setFlownHull(this.hullOnLaunch);
				this.hullOnLaunch = null;
			}
			if (
				this.musicFirsts.includes("hull-bought") &&
				!this.musicFirsts.includes("dvorak-largo")
			)
				this.conductor.cue("newHull");
			// **This is where `dockedAt` becomes null**, so this is where the
			// record stops describing a parked ship. Left to the debounce, a tab
			// closed in the first moments of a launch reloaded as still parked —
			// which is what the flush above was wrongly credited with
			// preventing.
			this.saveDirty();
		}
		if (
			wasAt &&
			((wasLaunching && this.dock.phase === "flying") ||
				(wasArriving && this.dock.phase === "docked"))
		)
			this.closePlayerTrafficEvent(wasAt, "lane");
		// The clock moved, so §6 moves with it: grants expire and hostility
		// decays while the player sits docked. This line is the reason the
		// caller's comment names what runs rather than implying the rest — it
		// was missing, and nothing failed.
		this.stepDockingProtocol();
		if (wasArriving && this.dock.phase === "docked") {
			this.faceCourierForward();
			this.sayScoopNotice();
		}
		if (!out.ship) return;
		this.world.ship.pos = out.ship.pos;
		this.world.ship.vel = out.ship.vel;
		this.setAttitude(out.ship.nose, out.ship.up);
		// The rates are zeroed for the reason the docking computer zeroes them:
		// the attitude is being placed directly, and a momentum term still
		// turning underneath it would fight the placement every frame — and
		// would still be turning on the frame a launch hands control back.
		this.leg.rates = { pitch: 0, yaw: 0, roll: 0 };
		this.leg.throttle = 0;
		// **A launch lets go moving (#408, the principal's playtest).** The law
		// eases to rest at its release, and with the throttle at zero the assist
		// held the ship there; it is handed over flying out along the axis at
		// the gate speed instead, with the throttle that keeps it, so it clears
		// the station until the pilot takes over.
		if (wasLaunching && this.dock.phase === "flying" && wasAt) {
			const { axis } = this.poseOfStation(wasAt);
			markShipPlaced(this.world);
			this.world.ship.vel = add(
				this.world.ship.vel,
				scale(axis, LAUNCH_EXIT_KMS),
			);
			this.leg.throttle = LAUNCH_EXIT_KMS / ASSIST_CAP_KMS;
		}
	}

	/**
	 * §12.2's launch, as the game's entry point for it.
	 *
	 * **The motion is this spec's and the control is #70's** — M9 puts the
	 * launch control on the Flight console. This method is the seam: what
	 * happens after it is pressed. **Control**, throughout — `CONTEXT.md`
	 * §Language reserves the other word for **Intervention**, which is a player
	 * action on a carrier's condition and not a thing on a console, and a word
	 * that reads past a glossary is a word that ends up meaning both.
	 */
	launch(): boolean {
		this.dismissRungNotice();
		if (this.refinerySaving || this.shipmentHandovers.saving) return false;
		if (this.dock.phase !== "docked" || !this.dock.stationId) return false;
		const stationId = this.dock.stationId;
		const press = pressLaunch(
			this.playerLaneRequests,
			stationId,
			this.world.gameTime,
			(readyAt) => this.trafficLaneRefusal(stationId, readyAt, "launch"),
		);
		if (press.kind === "held") {
			this.launchHold = press.hold;
			return false;
		}
		this.launchHold = null;
		const { readyAt } = press;
		this.dock = requestLaunch(
			this.dock,
			this.apertureFrameOf(this.dock.stationId),
			this.interiorOf(this.dock.stationId),
			this.world.gameTime,
			// Fly clear before letting go (#408): two lengths of the hull flown.
			LAUNCH_CLEAR_HULL_LENGTHS * this.flownEnvelope.lengthKm,
		);
		if (this.dock.phase === "launching") {
			this.faceCourierForward();
			this.armedFireGroup.reset();
			// The console is gone; its last refusal goes with it, or the next
			// dock opens on a sentence about a station the ship has left (#443).
			this.clearStationRefusal();
			this.openPlayerTrafficEvent(stationId, "lane", readyAt, "launch");
			// D4's undock flush, which since #660 D1 (node #702) also writes
			// `lastDocked`: a death restores the commander **as it launched**,
			// with what it bought here. **The record still names the station
			// here** — `commanderRecord` reads every phase that is not `flying`,
			// and this runs inside `phase === "launching"` — so the checkpoint
			// re-docks at this station on a death's reload (node #658's docked
			// restore), and `live` restores a ship on rails on its way out like
			// any other non-flying phase. What actually clears `dockedAt` is the
			// outward crossing below, and that is where the second write is.
			this.saveDirty();
			this.saveFlush("undock");
		}
		return this.dock.phase === "launching";
	}

	/** How long a held launch waits, from the turn it holds (#521). */
	private launchHoldWaitS(stationId: string): number | null {
		const request = this.playerLaneRequests.get(stationId);
		if (request?.movement !== "launch") return null;
		return (
			this.trafficLaneWait(stationId, request.readyAt, "launch")?.waitS ?? null
		);
	}

	/** Give up a held launch (#314). The request goes with it. */
	cancelLaunch() {
		const hold = this.launchHold;
		if (!hold) return;
		this.launchHold = null;
		cancelHeldLaunch(this.playerLaneRequests, hold);
	}

	/**
	 * Retry a held launch, or end it once there is nothing to launch from (#314).
	 *
	 * Every step and every phase: a hold outliving the dock — a restore, a
	 * reset — would leave a launch request no one acts on, which is the starved
	 * Traffic the old delete prevented.
	 */
	private stepHeldLaunch() {
		const hold = this.launchHold;
		if (!hold) return;
		if (heldLaunchStep(hold, this.dock) === "cancel") this.cancelLaunch();
		else this.launch();
	}

	/** A key went up, whatever screen owns it now: the one place
	 *  `keysPhysicallyDown` is let go of. The key is `keyDispatch`'s release
	 *  key, the same one `onKey` added, so the two cannot disagree on case. */
	private releasePhysicalKey(e: KeyboardEvent) {
		const route = this.keysPhysicallyDown.route({
			key: e.key,
			code: e.code,
			down: false,
			repeat: e.repeat,
			altKey: e.altKey,
			ctrlKey: e.ctrlKey,
			metaKey: e.metaKey,
			editable: false,
		});
		if (route.kind === "release") {
			// A release and a new press can both arrive before the next frame.
			// Cancel now, or that frame sees only the new press and inherits the
			// old fill or spent latch. Another physical eject source still down
			// keeps the aggregate hold continuous.
			if (!this.ejectDown()) this.ejectHold = EJECT_IDLE;
		}
	}

	/** Whether the eject control is physically down, wherever it is — the
	 *  reading that keeps a spent hold spent (`stepEjectControl`). */
	private ejectDown(): boolean {
		return (
			isHeld(
				this.bindings,
				"fly.eject",
				this.keysPhysicallyDown.down,
				this.view,
			) || padEjectDown(this.padFrame)
		);
	}

	eject(): void {
		this.ejectControl.eject();
	}

	stepEject(dt: number): void {
		this.ejectControl.step(dt);
	}

	private stepHullAlarm(dt: number): void {
		const step = stepHullAlarm(
			this.leg.hullAlarm,
			{
				hull: this.condition.hull,
				hullMax: this.condition.hullMax,
				sinceStruckS: this.condition.sinceStruckS,
				flying: flightLive(this.dock.phase) && !this.openingActive,
				alive: !this.dead && isAlive(this.condition),
			},
			dt,
		);
		this.leg.hullAlarm = step.alarm;
		if (!step.sound) return;
		this.comms.warningSounded();
		this.play({ kind: "alert" });
	}

	private commsGlass: CommsGlass | null = null;
	private commsPlace: MarkerLabelBounds | null = null;
	private wheelTurn = WHEEL_AT_REST;

	readonly comms = new CommsControl({
		gameTime: () => this.world.gameTime,
		inFlight: () => this.radioOpen(),
		onGlass: () =>
			this.radioOpen() && this.flightGlassShown() && !this.photoMode,
		missileIncoming: () =>
			this.missileCombat.missiles.some((m) => m.targetId === "player"),
		who: (partyId) => this.commsPresence(partyId),
		target: () => this.hailTarget(this.targetId),
		facts: () => NOTHING_KNOWN,
		requestDocking: (key) => this.dockingAnswer(key),
		shipSays: (text) => {
			if (this.dock.phase !== "docked") return;
			this.stationConsoleMessage = text;
			this.updateCockpit();
		},
		tone: () => this.consoleNotify("message"),
	});

	ringFrom(contactId: string): boolean {
		const target = this.hailTarget(contactId);
		return (
			target?.crewed === true &&
			this.comms.ring({ speaker: target.speaker, reachKm: HAIL_RANGE_KM })
		);
	}

	private radioOpen(): boolean {
		return (
			!this.dead &&
			!this.openingActive &&
			flightLive(this.dock.phase) &&
			this.witchspace.kind === "idle"
		);
	}

	private padMoment(): PadMoment {
		if (!this.radioOpen()) return "scripted";
		return this.comms.listOnGlass ? "list" : "flying";
	}

	private stationParty(stationId: string) {
		return {
			id: this.stationKey(stationOf(this.world.system, stationId)),
			type: "station" as const,
			name: this.nameOfStation(stationId),
			does: STATION_DOES,
		};
	}

	private stationOfParty(partyId: string): string | null {
		return (
			this.world.system.contents.stations.find(
				(station) => this.stationKey(station) === partyId,
			)?.id ?? null
		);
	}

	private hailTarget(id: string | null): HailTarget | null {
		const body = id === null ? null : this.bodyFor(id);
		if (!id || !body) return null;
		const at = {
			crewed: true as const,
			distanceKm: length(sub(body.pos, this.world.ship.pos)),
			busy: null,
		};
		if (body.kind === "station")
			return {
				...at,
				...voiced("station", this.stationParty(id)),
				attacked: false,
			};
		const ship = { id, type: "ship" as const, name: body.name };
		if (id === this.raiderContact.id && this.raiderListed)
			return {
				...at,
				...voiced("raider", { ...ship, does: null }),
				attacked: false,
				busy: "fight",
			};
		if (id === this.tenderContact.id && this.tenderListed)
			return {
				...at,
				...voiced("tender", { ...ship, does: null }),
				attacked: this.tenderStruck(),
			};
		const key = id as CarrierKey;
		const actor = this.trafficActorByKey(key);
		if (!actor || !this.trafficContacts.has(key)) return { crewed: false };
		const { voice, does } = tradeOf(actor.hullId);
		const phase = this.trafficRouteByKey(key)?.phase;
		const inLane =
			phase === "departing" || phase === "arriving" ? "transit" : null;
		return {
			...at,
			...voiced(voice, { ...ship, id: this.carrierParty(actor), does }),
			attacked: this.carrierStruck(key),
			busy: this.trafficEngagements.has(key) ? "fight" : inLane,
		};
	}

	private carrierParty(actor: TrafficActor): string {
		return shipPartyId(
			actor.key,
			this.carrierCondition(actor.key).instanceOrdinal,
			this.trafficVoyage(actor),
		);
	}

	private carrierStruck(key: CarrierKey): boolean {
		return (
			this.trafficEngagements.get(key)?.struckOnce === true ||
			assaultCharged(this.legalStatus(), key)
		);
	}

	private tenderStruck(): boolean {
		const { fore, aft, shieldMax, hull, hullMax } = this.tenderCondition;
		return Math.min(fore, aft) < shieldMax || hull < hullMax;
	}

	private commsPresence(partyId: string): Presence {
		const contactId = this.contactOfParty(partyId);
		if (contactId === null) return "destroyed";
		const seen = this.hailTarget(contactId);
		return seen?.crewed && seen.speaker.party.id === partyId
			? {
					distanceKm: seen.distanceKm,
					onScanner: true,
					firedOn: seen.attacked,
				}
			: "gone";
	}

	private contactOfParty(partyId: string): string | null {
		const station = this.stationOfParty(partyId);
		if (station) return station;
		if ([this.raiderContact.id, this.tenderContact.id].includes(partyId))
			return partyId;
		const { key, instanceOrdinal } = shipOfParty(partyId);
		const carrier = this.carrierCondition(key);
		return carrier.condition === "destroyed" ||
			carrier.instanceOrdinal !== instanceOrdinal
			? null
			: key;
	}

	private dockingAnswer(partyId: string): string {
		const id = this.stationOfParty(partyId);
		const station = this.stationsByRange().find((s) => s.id === id);
		if (!station || station.km > VICINITY_KM) return TOO_FAR_TO_DOCK;
		const { clearance } = this.askForClearance(station).state;
		const line = clearanceLine({ kind: "none" }, clearance);
		return line ? COMMS_LINES[line].text : TOO_FAR_TO_DOCK;
	}

	private walkCommsByWheel(e: WheelEvent) {
		if (!this.canvasHoldsLock() || !contextFliesShip(this.readPadContext()))
			return;
		e.preventDefault();
		const px = e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 100;
		const { turn, step } = wheelStep(
			this.wheelTurn,
			e.deltaY * px,
			e.timeStamp,
		);
		this.wheelTurn = turn;
		if (step !== 0) this.command(step > 0 ? "comms.next" : "comms.previous");
	}

	private takenOnGlass(): MarkerLabelBounds[] {
		const cue = document.querySelector("#live-cockpit .lc-request-cue");
		const box = cue?.getBoundingClientRect();
		const missiles = this.leg.missileRender;
		return [
			...(box && box.width > 0 ? [box] : []),
			...(missiles
				? [
						{
							left: missiles.x,
							top: missiles.y,
							right: missiles.x + missiles.width,
							bottom: missiles.y + missiles.height,
						},
					]
				: []),
			...(this.firstDayControlsBox ? [this.firstDayControlsBox] : []),
		];
	}

	private updateCommsGlass() {
		const say = (id: CommandId) => {
			const pad = boundNames(
				this.bindings,
				id,
				(t) => t.kind === "pad-button" && this.padFrame?.connected === true,
			);
			return anyOf([spoken(this.bindings, id), ...pad]);
		};
		this.commsPlace =
			this.commsGlass?.update(
				this.comms.block(),
				() => ({
					talk: say("comms.talk"),
					next: say("comms.next"),
					previous: say("comms.previous"),
				}),
				this.overlay.width,
				() => this.takenOnGlass(),
			) ?? null;
	}

	private hullAlarmLine(): string | null {
		return this.leg.hullAlarm.due && !this.ejectWarningDue
			? hullAlarmText(printHullPercent(this.condition))
			: null;
	}

	private hostileDamagePerS(): number {
		const raider = this.duelRaider();
		return Math.max(
			0,
			raider && this.leg.encounter
				? fittedDps({
						hull: RAIDER_HULL_ID,
						loadout: this.encounterFit(this.leg.encounter),
					})
				: 0,
			...[...this.trafficEngagements.values()]
				.filter((e) => e.intent === "attacker" && e.loadout)
				.map((e) => fittedDps({ hull: e.hullId, loadout: e.loadout! })),
		);
	}

	/** The arrival turn the player holds at a station: the turn
	 *  `stepArrivalTurns` registered keeps its first stamp, computer or
	 *  hand-flown, and only with no turn held is it asked as of now. Read by the
	 *  crossing and by the wait on the glass, so the two judge the same turn
	 *  (#521). */
	private arrivalReadyAt(stationId: string): number {
		const request = this.playerLaneRequests.get(stationId);
		return request?.movement === "arrival"
			? request.readyAt
			: this.world.gameTime;
	}

	/** Traffic's reason and wait for the player's turn at a lane (#521). */
	private trafficLaneWait(
		stationId: string,
		readyAt: number,
		movement: LaneRequest["kind"],
	) {
		return playerLaneWait({
			authorityReady: this.trafficAuthorityReady(),
			routes: this.trafficRoutes,
			stationId,
			readyAt,
			movement,
			gameTime: this.world.gameTime,
		});
	}

	/** One arbitration rule for the player's two directions through the lane. */
	private playerWinsTrafficLane(
		stationId: string,
		readyAt: number,
		movement: "arrival" | "launch",
	): boolean {
		return this.trafficLaneRefusal(stationId, readyAt, movement) === null;
	}

	/**
	 * Why the lane is not the player's yet, or `null`.
	 *
	 * Cold parked projections make berth occupancy truthful, but they do not
	 * reconstruct an actor already committed to the shared transit lane — so
	 * an authority still warming refuses. A pre-registered computer/launch
	 * request is represented in Traffic's authority timeline, but it still
	 * competes by the same oldest-ready ordering: registration prevents later
	 * generated turns from overtaking; it does not grant the player priority
	 * over an older queued Carrier. The order itself is `playerLaneRefusal`'s.
	 */
	private trafficLaneRefusal(
		stationId: string,
		readyAt: number,
		movement: LaneRequest["kind"],
	): LaneRefusal | null {
		return playerLaneRefusal({
			authorityReady: this.trafficAuthorityReady(),
			routes: this.trafficRoutes,
			stationId,
			readyAt,
			movement,
		});
	}

	/** Skip the traversal in progress. Unconditional on both sides since §13.3:
	 *  an arrival's skip completes at the reserved berth, a launch's outside the
	 *  aperture. E4's per-type novelty flags are retired, not stored. */
	skipDockTraversal(): boolean {
		if (!canSkipTraversal(this.dock)) return false;
		const stationId = this.dock.stationId;
		this.dock = skipTraversal(this.dock, this.world.gameTime);
		if (this.dock.phase === "docked") this.faceCourierForward();
		if (stationId) this.closePlayerTrafficEvent(stationId, "lane");
		this.sayScoopNotice();
		return true;
	}

	/** The docking computer's stick for this frame, or `null` when it is not
	 *  flying. It sets the throttle itself; the Hull step turns the hull. */
	private stepDockingComputer(
		dt: number,
		approaches: Map<string, DockingApproach>,
	): HullHands | null {
		// Taken before anything can return. Every early exit leaves the corridor,
		// so the stored phase is idle unless a step runs and records its own.
		this.dockingComputer.beginStep();
		if (!this.dockingComputer.engaged || this.dockedAt) return null;
		// The first entry is the nearest station: `dockingApproaches` walks in
		// range order.
		const [nearestId, approach] = approaches.entries().next().value ?? [];
		if (!nearestId || !approach) return null;
		const previousPhase = this.dockingComputer.phaseAt(nearestId);
		const { frame } = approach;
		// One step of the computer, flown (#648): the controller, the follower
		// and the throttle are `flyComputer`'s, and the harness flies the same
		// function. What stays here is the lane, the notice and the cancel.
		const flight = flyComputer({
			frame,
			pose: approach.pose,
			state: this.dockingStateOf(nearestId),
			gameTime: this.world.gameTime,
			previousPhase,
			follower: this.computerFollower,
			perf: this.flownPerformance,
			dt,
			// The computer waits at the corridor entrance instead of testing a busy
			// aperture and bouncing. An older non-preemptive movement still
			// finishes; once it does, Traffic sees this request and later actors
			// queue behind it.
			runInHeld: () => {
				const pending = this.playerLaneRequests.get(nearestId);
				const readyAt =
					pending?.movement === "arrival"
						? pending.readyAt
						: this.world.gameTime;
				this.playerLaneRequests.set(nearestId, {
					readyAt,
					movement: "arrival",
				});
				return !this.playerWinsTrafficLane(nearestId, readyAt, "arrival");
			},
		});
		this.dockingComputer.recordPhase(flight.phase);
		if (!flight.engaged) {
			// **Silent disengagement is the failure mode here** — a grant taken at
			// the far edge of `VICINITY_KM` expires mid-approach (§11.7), which is
			// precisely when this fires. Leaving the throttle where the computer
			// put it would hand back a ship still closing at a speed nobody chose,
			// so the throttle goes to zero, and the prompt line says why (#597).
			this.cancelComputerApproach({ refused: flight.refused });
			this.leg.throttle = 0;
			this.leg.dockingNotice = computerNotice(flight.refused, {
				stationId: nearestId,
				rangeKm: length(approach.pose.rel),
			});
			return null;
		}
		this.leg.throttle = flight.throttle;
		return { stick: flight.stick, turnAssist: true };
	}

	/**
	 * Where the ship points and how it spins after a Hull step (#646). The
	 * quaternion stays the truth (#646 D3): the step is handed its nose and up
	 * and its result is written back through `setAttitude`, the one place an
	 * attitude becomes a quaternion.
	 */
	private applyHullTurn(step: HullStep) {
		this.setAttitude(step.nose, step.up);
		this.leg.rates = step.rates;
	}

	/**
	 * A turn in cruise (§1, #10): the attitude vents turn the hull and cruise
	 * moves it. It is a vent turn like any other (`flight-model.md` §3.11,
	 * #647): the sound hears it, the plumes draw it and the cue reads its
	 * Saturation. Only the translation is cruise's, so the linear family never
	 * saturates here.
	 */
	private turnInCruise(dt: number, hands: HullHands): HullStep {
		const step = stepHull(
			this.world.ship,
			{ nose: this.nose(), up: this.shipUp(), rates: this.leg.rates },
			{ ...hands, translation: null },
			dt,
			this.flownPerformance,
		);
		this.applyHullTurn(step);
		this.rotationShare = thrustShares(
			step.firing,
			this.flownPerformance,
		).rotation;
		this.ventFiring = step.firing;
		this.saturationCue = stepSaturationCue(
			this.saturationCue,
			step.saturated,
			this.world.gameTime,
		);
		return step;
	}

	/**
	 * Point the ship, given a nose and an up.
	 *
	 * The up is re-orthogonalised against the nose, because two independently
	 * slewed directions are not an attitude until they are perpendicular.
	 *
	 * Public because §9.2's probes script an approach with a deliberate roll
	 * error and need the renderer's own attitude law rather than a second
	 * spelling of it — the same reason `step` and `render` are public.
	 */
	setAttitude(nose: Vec3, up: Vec3) {
		// The orthonormalisation is `docking.ts`'s, not a second copy here: the
		// headless harness that flies the autopilot needs the same law, and the
		// tier that verifies a thing should not carry its own version of it.
		const basis = orthonormalise(nose, up);
		if (!basis) return;
		const f = new THREE.Vector3(basis.nose.x, basis.nose.y, basis.nose.z);
		const u = new THREE.Vector3(basis.up.x, basis.up.y, basis.up.z);
		const right = new THREE.Vector3().crossVectors(f, u);
		// Columns are (right, up, back): the mesh's nose is -Z, which is what
		// `nose()` reads back out.
		this.orientation.setFromRotationMatrix(
			new THREE.Matrix4().makeBasis(right, u, f.clone().negate()),
		);
	}

	/**
	 * What is selected on frame one.
	 *
	 * One method with two callers — the constructor and `resetFlightToStart` — because
	 * it was briefly two copies and they diverged immediately: the reset set
	 * `null` while a boot selects the nearest station, and a browser check with
	 * its own hardcoded `null` reported that as boot state for five runs. The
	 * name scan in `tests/leg-reset-coverage.test.ts` compares names, not
	 * values, and would never have caught it. One expression cannot disagree
	 * with itself.
	 */
	private selectBootTarget() {
		// Something is selected on frame one: a cruise panel with an empty target
		// field on boot reads as broken.
		this.targetId = this.nearestOfKind("station")?.id ?? null;
	}

	/**
	 * Put the **flight session** back where a fresh boot leaves it, without
	 * rebuilding the world.
	 *
	 * ## Who this is for
	 *
	 * `probe-arrival.mjs` flies two cruise legs and needs the second to start
	 * where the first did. It used to get that by reloading the page between
	 * them, which timed out at 30 s against a 4.2-7.4 s cold boot — the leg
	 * before it runs a full step-and-render loop inside one `page.evaluate`, so
	 * the navigation is the first call that has to interrupt whatever that left
	 * running, and the timeout landed there rather than on the cause. #121
	 * ratified removing the navigation instead of raising the number.
	 *
	 * ## What it is, and what it deliberately is not
	 *
	 * A **ship-state reset within one system**, never a rebuild.
	 * `resetWorldToStart` in `sim.ts` carries the argument for why, and owns the
	 * clock, the bodies and the arrival point. Neither the reasoning nor the
	 * values are restated here; what is left is this class's own session state.
	 *
	 * ## On being reachable from a production console
	 *
	 * `private` is erased at runtime and this instance is published whole as
	 * `window.__seelite`, which is why the combat rig's loop control took three
	 * attempts to place and why `probe-boot.mjs` walks the prototype chain to
	 * keep it off. This method is deliberately *not* held to that, and the
	 * difference is the state each one leaves behind. Stopping the frame loop
	 * puts the page somewhere the game never goes and cannot leave, and there is
	 * no way back. This lands somewhere the game does go, with the loop running —
	 * but only for what its name covers. **Called mid-dock it leaves the docking
	 * session part-way through**, which is a state no boot produces; that is why
	 * the method is `resetFlightToStart` and not `resetToStart`, and it is the
	 * limit below rather than a footnote to a safety claim.
	 *
	 * It adds no *reach*: the ship, the clock and the whole session are already
	 * writable fields on the published object, so anything this can do was a few
	 * assignments away. What it adds is a **name** on the shipped console
	 * surface, which #89's save/load will be expected to keep working rather
	 * than to replace.
	 *
	 *
	 * ## What it does not reset, and why the name says so
	 *
	 * The **docking session**. `dock` and the commerce clock stamp are written
	 * by `stepDockPhase` and `enterArrival`, neither of which is on the coverage
	 * scan's declared list — so the guard cannot
	 * see this gap either, which is why it is written here and why the method is
	 * named for the half it does deliver. Called after a leg that entered an
	 * aperture it would put the ship at the arrival point with a docking phase
	 * part-way through. `probe-arrival` never docks. Anything that does needs the
	 * docking path added to this method **and** to `LEG_PATH`, and then the name
	 * can lose its qualifier.
	 *
	 * ## Why the list is long
	 *
	 * Because a short one would be wrong. `tests/leg-reset-coverage.test.ts`
	 * reads this method and every method a leg runs through, and goes red if the
	 * flight path assigns a field this does not. The failure it exists to
	 * prevent is silent: a forgotten field starts the next leg in a state no
	 * player ever has, and the probe flying that leg reports a well-formed
	 * number about the wrong start.
	 *
	 * The caches are in the list for a sharper reason than tidiness. They are
	 * stamped with the clock, and this is the only operation in the game that
	 * moves the clock backwards — a value stamped at t=900 and read at t=0 is
	 * being asked something a forward-only game never asks it.
	 */
	/**
	 * Everything held *about a system* — dropped when the ship is no longer in
	 * one.
	 *
	 * Two kinds, and they are here together because they have one lifetime.
	 * **Per-station protocol state**: a grant is a berth reservation (#147), and
	 * there is no berth in the new system to honour one at. **Caches**: every one
	 * below is keyed on a body set or on a clock that has just changed under it.
	 *
	 * Extracted from `performJump` in sage round 4 — that method had grown to
	 * hold world movement, renderer rebuild, protocol teardown and cache
	 * invalidation in one block, so the four evolved together whether or not
	 * they meant to.
	 */
	private clearSystemScopedState() {
		this.dockingStates.clear();
		this.berthOccupancy.clear();
		this.interiors.clear();
		this.stationConsoleCache = null;
		this.stationConsoleCacheKey = null;
		this.massesCache = null;
		this.massesAt = Number.NaN;
		this.etaCache = null;
		this.etaAt = Number.NEGATIVE_INFINITY;
		this.navEtaCache.clear();
		this.navEtaAt = Number.NEGATIVE_INFINITY;
		this.navOrder = [];
		this.leg.selectableCache = null;
		// #43: the relay is the system's; its plan and its hull go with the system.
		this.relayPlanSystem = -1;
		this.relayPlanCache = null;
		this.relayHull = RELAY_INTEGRITY;
		this.relayHullInstance = 0;
		// Not `defenderWatches` (#515, sage round 2): its keys carry the system,
		// and clearing it on a jump replayed ordinal 0 on return — which redraws
		// the slot whose defender the pilot killed, sends nobody and spends the
		// instance, so a jump away and back bought a quiet relay.
		this.tenderCondition = fullCondition(RELAY_TENDER_HULL_ID);
		this.tenderView = null;
	}

	/**
	 * Everything a flight session is, cleared — the state that must not survive
	 * arriving somewhere new, whether that is a jump or a reset to the start.
	 *
	 * **Extracted because it was written twice** (sage round 2). `performJump`
	 * and `resetFlightToStart` both spelled these fifteen assignments, and only
	 * one of them is watched by `tests/leg-reset-coverage.test.ts` — so a field
	 * added to the flight session would have been zeroed on a reset and left
	 * running across a jump, which is the half nothing would have caught.
	 *
	 * What is deliberately **not** here is what the two do differently:
	 * a reset refills the drive charge and clears the jump charge, because a
	 * boot has both; a jump refills neither, since §7 refills the drive on
	 * docking and a jump is not a dock. Caches and per-station protocol state
	 * stay at their call sites for the same reason — a jump has a system's worth
	 * to drop and a reset has a clock rewind's worth.
	 */
	private clearFlightSession() {
		this.missileCombat.reset();
		this.leg = newFlightLeg();
		this.abortSystemSweep();
		for (const drawn of this.derelictMeshes.values())
			this.disposeDrawnDerelict(drawn);
		this.derelictMeshes.clear();
		for (const [key, contact] of this.wreckContacts)
			this.dropWreckContact(key, contact);
		// And their contacts, now, rather than on the next step: `performJump`
		// refreshes the scanner before any step runs, so the arrival frame would
		// otherwise carry the old system's canister blips — and a reset while
		// docked returns through `stepDockPhase` before the sync, leaving them
		// selectable until launch (sage #353).
		this.syncCargoContacts();
		// And the eject's row and hold (node #703): a refusal about the leg
		// that was left says nothing here, and a hold starts again from nothing
		// rather than finishing on time banked before it. The event list is a
		// record and is kept. **A spent hold stays spent while it is down**
		// (sage round 6): `performJump` lets go of no key, so a pilot who
		// ejected and kept the key down through a jump would otherwise eject
		// again on arrival with no release made. Idle, the turned head's
		// answer, and only a release clears `spent`.
		this.ejectHold = idleEjectHold(this.ejectHold, this.ejectDown());
		this.setLocalFrame(null);
		this.dockingComputer.disengage();
		this.computerFollower.reset();
		this.dropPointer();
		this.comms.leaveFlight();
	}

	resetFlightToStart() {
		// **Asked before the reset, because afterwards the answer is always yes.**
		// `resetWorldToStart` is total: from another star it rebuilds the start
		// system rather than refusing. The renderer's meshes and body maps are
		// the departed system's, so without the rebuild below a reset after a
		// jump simulates one system while drawing another — sage round 3 (codex)
		// caught this as the cost of round 2's fix, which is the shape this node
		// has hit twice now.
		const replacesSystem = !canResetWorldToStart(this.world);
		resetWorldToStart(this.world);
		this.gunFiredNow = false;
		// A reset is a new start, and its clock runs from zero again (#515).
		this.defenderWatches = {};
		if (replacesSystem) {
			this.rebuildSystem();
			// **And the state held *about* that system.** Round 3 rebuilt the
			// meshes and stopped there; `clearSystemScopedState` did not exist
			// until round 4, and round 5 caught that the reset never gained it.
			// Station ids are per-system and reused, so a reset after docking in
			// a jumped-to system would hand the start system that system's
			// cached interior and its live docking state under the same id.
			this.clearSystemScopedState();
			// `render` can follow this reset before another simulation step. Replace
			// the departed system's traffic now so that frame cannot draw stale routes;
			// this seeds only parked traffic and leaves full authority to normal warm-up.
			this.ensureTrafficActors();
		}
		this.clearFlightSession();
		this.armedFireGroup.reset();
		// A reset is a boot, and a boot has a whole ship. Here and not in
		// `clearFlightSession`, which a jump shares: a jump repairs nothing.
		this.condition = this.flownFullCondition();
		// A new flight is not on a pass, so its glass has no SCOOPING line (#932).
		this.scooping = false;
		// `collision.md` §4.3's ghost record is the flight's, and a reset is a
		// new flight: a second leg reads only its own placements.
		this.collisionGhostSteps = 0;
		this.lastCollisionGhost = null;
		this.collisionImpacts = 0;
		this.lastCollisionImpact = null;

		// **#241's gate goes back to shut, which is where a boot in open space
		// finds it.** Left open, a reset would draw both passes for the whole
		// close window — thirty frames of a doubled frame at the arrival point,
		// where they darken 0.002% of it. `applyOcclusion` writes the two flags
		// straight away rather than waiting for the next `render`, so a probe
		// that resets and reads them back sees the reset state.
		this.occlusionGate = CLOSED_GATES;
		this.applyOcclusion();

		// #544's thrust shares: a reset is a ship at rest, and the flight sound
		// may read them on a frame that runs no step (the opening steps on its
		// own schedule).
		this.driveShare = 0;
		this.lateralShare = 0;
		this.rotationShare = 0;
		// A ship at rest fires nothing and has no cue up (#621). Assigned here
		// rather than through a helper: `leg-reset-coverage` reads this body's
		// own assignments against the flight path's.
		this.ventFiring = {};
		this.saturationCue = quietCue();
		// And its memory (sage round 3): a reset taken in cruise would cue a
		// drop on the next frame, and a hot hull would carry its cooling clicks
		// into the fresh start.
		this.flightSoundState = QUIET_FLIGHT;

		// A boot has no jump charging, so a reset has none either.
		// `resetWorldToStart` rebuilds the start system when the ship is
		// elsewhere, so this method is total after a jump too — it was not, for
		// one review round, and the throw reached this published handle (#187).
		this.jumpCharge = idleCharge();
		this.jumpNotice = "";
		// And no transition: no effect held, no cue sounding, no rift left over.
		this.witchspaceHeldAt = null;
		this.cruiseLightHeldAt = null;
		// Both through `setWitchspace`, so an exit cut short stops its cues: the
		// ride and the rift run for seconds, and an abort leaves an exit as it is.
		this.setWitchspace(abortWitchspace(this.witchspace));
		this.setWitchspace(idleWitchspace());
		this.clearArrivalRift();
		this.chargeAu = this.chargeCapacityAu;
		// Selection is not written by the flight path, so the coverage scan does
		// not ask for it, and it is not spelled here either — the constructor and
		// this method call the same `selectBootTarget`. Two copies is how the
		// first version came to set `null`, a state no boot produces, and stay
		// green for five runs.
		this.selectBootTarget();

		// **Attitude, and it is not one of the assignments above.** `step` turns the
		// ship with `this.orientation.multiply(turn)` — an in-place mutation of a
		// `readonly` field, so a scan looking for `this.x =` cannot see it, and
		// the first version of this method restored position and velocity while
		// leaving the nose pointing wherever the last leg finished. A boot calls
		// `faceTheStar`, so this does. The coverage test now reads in-place
		// mutation as its own class for exactly this reason.
		this.faceTheStar();
		this.keys.clearAll();
		this.navEtaCache.clear();
		this.navOrder = [];

		this.massesCache = null;
		this.massesAt = Number.NaN;
		this.etaCache = null;
		this.etaAt = Number.NEGATIVE_INFINITY;
		this.navEtaAt = Number.NEGATIVE_INFINITY;
		this.leg.selectableCache = null;
	}

	// ---- §8's jump (#187) ---------------------------------------------------

	/** The hyperspace tank, light years — the commander's, and on the handle so
	 *  a probe reads the game's number rather than its own. */
	get fuelLy(): number {
		return this.commander.fuelLy;
	}

	/**
	 * And writable, for the same reason `chargeAu` is.
	 *
	 * §8.3's course row reddens on exactly the condition `planJump` refuses
	 * (#117 D3), and the browser tier has to *reach* that condition to check
	 * that the refusal paints rather than merely that a record says so. The
	 * alternative is a probe reaching through the handle into `commander`,
	 * which is a second path to one quantity and the thing every accessor on
	 * this handle exists to prevent.
	 */
	set fuelLy(ly: number) {
		// A new commander rather than an edit of the live one, for
		// `ladderAfterPlay`'s reason (#631). It has never saved.
		this.commander = { ...this.commander, fuelLy: ly };
	}

	/**
	 * The tank's capacity, likewise: the flown hull's `tankLy` plus any fitted
	 * tank (#926). What the HUD fuel line and the station fuel gauge show, and
	 * never the range check. A getter rather than a field, because a restored save
	 * names the hull and loadout after construction.
	 */
	get fuelCapacityLy(): number {
		return commanderFuelCapacityLy(this.commander);
	}

	/**
	 * The longest single jump: the flown hull's `tankLy` (#185 D1, #554), which
	 * a fitted tank does not raise (#873 R1). The chart, the finder, the route
	 * planner and the job board read this one.
	 */
	get jumpRangeLy(): number {
		return commanderJumpRangeLy(this.commander);
	}

	/** The drive charge's capacity: the flown hull's `chargeAu` (#185 D6). The
	 *  regeneration rate is one constant for every hull. */
	get chargeCapacityAu(): number {
		return HULL_SPECS[this.commander.hull].chargeAu;
	}

	/**
	 * The commander's balance, credits — likewise on the handle so a probe reads
	 * the game's number rather than its own.
	 *
	 * Here because a station action is otherwise invisible from outside: #283's
	 * panel probe has to show that Cross on a BUY row *bought something*, and
	 * "a row was focused" is not that.
	 */
	get creditsCr(): number {
		return this.commander.credits;
	}

	/**
	 * Commit to a destination, or clear one — the chart's "set course" button,
	 * arriving through `onCourse`.
	 *
	 * Held here rather than in the chart so it survives the tab being closed;
	 * see the `course` field.
	 */
	setCourseTo(course: Course | null) {
		this.course = course;
		this.jumpNotice = "";
		if (installedGame === this) this.startModelQueue();
	}

	/**
	 * Commit to a destination by system index, through `setCourse`.
	 *
	 * On the handle so the browser tier drives the **shipped** commit — the same
	 * function the chart's "set course" button calls — rather than assembling a
	 * `Course` literal beside its own copy of `COURSE_SCHEMA_VERSION`. A probe
	 * with its own copy of a constant goes falsely red the day the module
	 * changes it, and a probe with its own copy of a *commit* is not checking
	 * the commit at all.
	 *
	 * **It is a second path to the commit, deliberately.** The chart's own
	 * `commitCourse` is a longer sequence — select, `setCourse`, hold, `onCourse`,
	 * recompute the legend and the card — and this skips all of it but the
	 * `setCourse`, because the chart need not be mounted for a course to exist
	 * (#187: the course is the game's, not the chart's). What the probe drives
	 * through this is the commit and the state, never the chart's button; the
	 * button is `probe-galaxy-map`'s.
	 *
	 * Returns whether a course was set: `setCourse` refuses a destination
	 * `planRoute` cannot reach.
	 */
	commitCourseTo(index: number): boolean {
		const here = this.world.system.record;
		const to = this.world.galaxy.systems.find(
			(s) => s.galaxy === here.galaxy && s.index === index,
		);
		if (to === undefined) return false;
		const course = setCourse(
			this.world.galaxy.systems,
			here,
			to,
			this.jumpRangeLy,
		);
		// **Both refusals leave any standing course alone.** An unknown index
		// returned early above while an unroutable destination fell through to
		// `setCourseTo(null)` — two refusals of one call, returning the same
		// `false` with opposite side effects.
		if (course === null) return false;
		this.setCourseTo(course);
		return true;
	}

	/**
	 * The next system on the set course, or `null`.
	 *
	 * **Never remembered as a cursor**: an off-plan jump re-plans instead of
	 * desyncing, which is `galaxy-route.ts`'s own rule and the reason a `Course`
	 * is a destination and not a chain. Re-derived whenever the course or the
	 * ship's system changes — this said "every time it is asked" while the body
	 * had been routed through `courseChain`'s cache.
	 */
	nextHop(): SystemRecord | null {
		// **Through the same cache the course row reads.** This ran
		// `courseProgress` — a 256-node Dijkstra with four typed-array
		// allocations — on every call, and `cruisePrompt` calls it from the
		// per-frame overlay draw. So the chain cache added for the row bought
		// the frame nothing while the identical search ran twenty lines away,
		// and the cache's own comment claimed the per-frame search was gone.
		const cue = this.courseChain();
		return cue?.nextHop ?? null;
	}

	/** `planJump` against this ship, this tank and this hull — the other
	 *  arguments are always these fields, and four sites spelled them. */
	private jumpDecision(to: SystemRecord) {
		return planJump(
			this.world.system.record,
			to,
			this.commander.fuelLy,
			this.commander.hull,
		);
	}

	/**
	 * Start §8's wind-up towards the next hop, or say why not.
	 *
	 * ## Why it refuses in the states it does
	 *
	 * The wind-up is the mechanic: you commit, you are vulnerable, and something
	 * has a few seconds to stop you. That only means anything in normal flight,
	 * so a jump is refused inside cruise, inside cruise's own spool, and while
	 * docked — one commitment at a time. Docked is the sharpest of the three:
	 * flight is suspended (#73's E5) and the ship is parked inside a station, so
	 * a jump from there would take the station's berth reservation with it.
	 *
	 * Every refusal writes `jumpNotice` rather than failing silently, because a
	 * key that sometimes does nothing is indistinguishable from a key that is
	 * not bound.
	 */
	chargeJump(): boolean {
		// **Before the clear, not after it.** The window's own notice is what
		// `cruisePrompt` prints while charging, so returning through the clear
		// blanked the line for the rest of the window — and the claim below that
		// every refusal writes a notice was false for exactly this arm.
		if (charging(this.jumpCharge)) return false;
		this.jumpNotice = "";
		if (this.dock.phase !== "flying") {
			this.jumpNotice = "cannot jump from a station";
			return false;
		}
		if (this.leg.regime === "cruise" || this.leg.spoolLeftS > 0) {
			this.jumpNotice = "drop out of cruise first";
			return false;
		}
		const to = this.nextHop();
		if (!to) {
			this.jumpNotice = this.course
				? "course complete — set another on the galaxy chart"
				: "no course set — pick one on the galaxy chart";
			return false;
		}
		const decision = this.jumpDecision(to);
		if (!decision.ok) {
			this.jumpNotice = jumpRefusalText(decision.refusal, to.name);
			return false;
		}
		this.jumpCharge = beginCharge(to.index);
		this.setWitchspace(beginWitchspace());
		this.jumpNotice = `jumping to ${to.name}`;
		return true;
	}

	/**
	 * The one way the player ship takes damage (#324).
	 *
	 * Damage cancels two windows, and a source that wrote the condition itself
	 * would have to remember both: §8's jump charge (`cancelJumpCharge`) and
	 * `in-system-travel.md` §4's cruise spool-up, which before #324 only the
	 * player's own key could cancel. The failed dock calls this today; weapon fire
	 * will.
	 */
	takeDamage(
		amount: number,
		side: ShieldSide,
		reason: string,
		destruction: DestructionCause,
	) {
		if (!(amount > 0) || this.dead) return;
		this.condition = applyDamage(this.condition, amount, side);
		this.noticeDestroyed(destruction);
		this.cancelJumpCharge(reason);
		this.cancelSpoolUp(reason);
	}

	/**
	 * The death path, for both places hull is spent: a hit (`takeDamage`) and a
	 * star's heat (`stepHullTemperature`, #931). Heat is not a hit, so it does
	 * not come through `takeDamage` and cancels no spool or jump charge: a
	 * pilot climbing out of a band on a spool would otherwise lose the spool
	 * to the heat that the climb is escaping.
	 */
	private noticeDestroyed(destruction: DestructionCause) {
		if (isAlive(this.condition) || this.dead) return;
		this.dead = true;
		this.clockHeld = true;
		this.leg.lastExit = "ship destroyed";
		// Not ejected, so the ship is lost, pod fitted or not (#660 D4).
		queueMicrotask(() => {
			void this.onDeath?.("destroyed", destruction);
		});
	}

	/**
	 * The ship's distance from its system's star, in the star's radii (#931).
	 * The star sits at the system origin (`placeBodies`), but its position is
	 * read rather than assumed.
	 */
	private starDistanceR(): number {
		const star = this.world.system.bodies.find((b) => b.kind === "star");
		if (!star || !(star.radiusKm > 0)) return Number.POSITIVE_INFINITY;
		return length(sub(this.world.ship.pos, star.pos)) / star.radiusKm;
	}

	/**
	 * `in-system-travel.md` §4's cruise spool-up, cancelled — by the player's
	 * key (no reason) or by damage. One method for both, for the reason
	 * `cancelJumpCharge` is one.
	 */
	cancelSpoolUp(reason?: string) {
		if (this.leg.spoolLeftS <= 0) return;
		this.leg.spoolLeftS = 0;
		this.leg.detour = null;
		this.leg.lastExit = reason
			? `spool-up cancelled — ${reason}`
			: "spool-up cancelled";
	}

	/**
	 * The pilot's trigger: Space, the left mouse button or the pad's Square, in
	 * flight. Off while the `?combat=1` rig runs, which reads the same inputs for
	 * its own gun. The mouse and the pad each stop where their rule says, and
	 * Space does not (#378): `mouseFireHeld` and `padFireHeld` own where.
	 */
	private triggerHeld(): boolean {
		return (
			!this.photoMode &&
			!this.combatRig &&
			!this.openingActive &&
			flightLive(this.dock.phase) &&
			(this.keys.down.has(" ") ||
				mouseFireHeld(
					this.mouseFiring,
					this.padContext(),
					this.consoleDrawnThisFrame,
				) ||
				padFireHeld(this.padFrame, this.padContext()))
		);
	}

	/** One carrier instance owns its fit across fights, scans and drops. */
	private npcFitFor(
		hull: HullId,
		key: CarrierKey,
		instanceOrdinal = this.carrierCondition(key).instanceOrdinal,
	) {
		return npcLoadout(hull, this.npcFitSeedFor(key, instanceOrdinal));
	}

	private npcFitSeedFor(
		key: CarrierKey,
		instanceOrdinal = this.carrierCondition(key).instanceOrdinal,
	) {
		return npcFitSeed(
			this.trafficHomeRecord({ key }).seed,
			key,
			instanceOrdinal,
		);
	}

	private encounterFit(encounter: Encounter): Loadout {
		if (encounter.loadout) return encounter.loadout;
		if (encounter.origin === "defender")
			return (encounter.loadout = this.npcFitFor(
				RAIDER_HULL_ID,
				encounter.slot.key,
			));
		const selection = selectRaiderFit(this.npcFitSeedFor(encounter.slot.key), {
			hull: this.flownHull,
			loadout: this.commander.loadout,
		});
		encounter.fitVerdict = selection.verdict;
		return (encounter.loadout = selection.loadout);
	}

	/** Only identified live combat contacts can acquire a missile lock. */
	private missileTarget(id: string | null): MissileTarget | null {
		if (!id) return null;
		const e = this.leg.encounter;
		if (e?.phase === "duel" && e.slot.key === id && e.raider)
			return {
				id,
				pos: e.raider.flight.ship.pos,
				vel: e.raider.flight.ship.vel,
				radiusKm: HULL_SPECS[RAIDER_HULL_ID].env.lengthKm / 2,
			};
		const actor = this.trafficActorByKey(id as CarrierKey);
		const contact = this.trafficContacts.get(id as CarrierKey);
		if (actor && contact) {
			const ship = this.trafficEngagements.get(actor.key)?.flight.ship;
			return {
				id,
				pos: ship?.pos ?? contact.pos,
				vel: ship?.vel ?? contact.velocity,
				radiusKm: HULL_SPECS[actor.hullId].env.lengthKm / 2,
			};
		}
		return null;
	}
	private missileControlsLive(): boolean {
		return (
			!this.dead &&
			!this.photoMode &&
			!this.openingActive &&
			!this.combatRig &&
			flightLive(this.dock.phase) &&
			this.leg.regime !== "cruise"
		);
	}
	private fireMissile() {
		if (!this.missileControlsLive()) return;
		const target = this.missileTarget(this.targetId),
			origin = this.weaponOrigin(),
			nose = this.weaponAim();
		// Revalidate at the press: a selection, turn, or obstruction since the
		// last simulation step cannot spend a stale lock.
		this.missileCombat.acquire(target, origin, nose, this.fightSolids(), 0);
		const loadout = this.missileCombat.launch(
			this.commander.loadout,
			target,
			origin,
			nose,
			this.world.gameTime,
		);
		if (!loadout) return;
		this.adopt(
			"ammunition",
			{
				holdings: {
					...this.holdings(),
					commander: { ...this.commander, loadout },
				},
				world: this.commerceWorld,
			},
			null,
		);
	}
	private fireEcm() {
		if (!this.missileControlsLive()) return;
		this.condition = {
			...this.condition,
			energy: this.missileCombat.ecm(
				this.commander.loadout,
				this.condition.energy,
				this.world.gameTime,
				this.world.ship.pos,
			),
		};
	}
	private stepMissileCombat(dt: number, solids: readonly AvoidSphere[]) {
		const control = this.missileCombat;
		if (!this.missileControlsLive()) {
			control.lock = null;
			control.missiles = [];
			control.enemy = null;
			return;
		}
		const origin = this.weaponOrigin(),
			nose = this.weaponAim(),
			now = this.world.gameTime;
		control.acquire(
			this.missileTarget(this.targetId),
			origin,
			nose,
			solids,
			dt,
		);
		const e = this.leg.encounter;
		if (e?.phase === "duel" && e.raider) {
			control.launchEnemy(
				{
					seed: this.npcFitSeedFor(e.slot.key),
					name: e.name,
					loadout: this.encounterFit(e),
				},
				e.raider.flight.ship.pos,
				e.raider.flight.nose,
				{
					id: "player",
					...this.world.ship,
					radiusKm: HULL_SPECS[this.flownHull].env.lengthKm / 2,
				},
				{ solids, now, dt },
			);
			if (control.enemy) {
				e.loadout = control.enemy.loadout;
			}
		} else control.enemy = null;
		const flying: Missile[] = [];
		const frame = this.assistFrameMotion(dt);
		for (const missile of control.missiles) {
			const target =
				missile.targetId === "player"
					? {
							id: "player",
							...this.world.ship,
							radiusKm: HULL_SPECS[this.flownHull].env.lengthKm / 2,
						}
					: this.missileTarget(missile.targetId);
			const step = stepMissile(
				missile,
				target,
				scale(add(frame.start, frame.end), 0.5),
				dt,
			);
			if (
				step.missile &&
				missileVisible(
					missile.pos,
					{ id: "", pos: step.missile.pos, vel: v3(), radiusKm: 0 },
					solids,
				)
			)
				flying.push(step.missile);
			if (step.hit && target && missileVisible(missile.pos, target, solids))
				this.landMissile(missile, target);
		}
		control.missiles = flying;
		// A kill or disappearance on this step drops the acquisition immediately.
		if (!this.missileTarget(control.lock?.targetId ?? null))
			control.lock = null;
	}
	private landMissile(missile: Missile, target: MissileTarget) {
		if (target.id === "player") {
			this.takeDamage(
				MISSILE.damage,
				sideStruck(this.nose(), sub(missile.pos, target.pos)),
				"missile hit",
				{
					kind: "missile",
					...(missile.shooterName ? { name: missile.shooterName } : {}),
				},
			);
			this.leg.struckFor = STRUCK_FLASH_S;
			return;
		}
		const e = this.leg.encounter;
		if (e?.slot.key === target.id && e.raider) {
			const landed = landRaiderImpacts(
				e,
				{
					...e.raider.flight.ship,
					impacts: [
						{
							damage: MISSILE.damage,
							side: sideStruck(
								e.raider.flight.nose,
								sub(missile.pos, target.pos),
							),
						},
					],
				},
				this.leg.encounterView,
			);
			if (!landed) return;
			if (landed.wreck)
				this.endEncounter(e, landed.encounter, landed.wreck, undefined);
			else {
				this.leg.encounter = landed.encounter;
				this.leg.encounterView = landed.contact;
			}
			return;
		}
		const actor = this.trafficActorByKey(target.id as CarrierKey);
		if (!actor) return;
		let engagement = this.trafficEngagements.get(actor.key);
		if (!engagement) {
			const route = this.trafficRouteByKey(actor.key);
			engagement = engage(
				{
					key: actor.key,
					hullId: actor.hullId,
					pos: target.pos,
					vel: target.vel,
					nose:
						route?.nose ??
						normalizeOr(sub(target.vel, this.localFrame()), v3(0, 0, -1)),
					up: route?.up ?? null,
					voyageOrdinal: this.trafficVoyage(actor),
					loadout: this.npcFitFor(actor.hullId, actor.key),
				},
				carrierInstanceSeed(
					this.trafficHomeRecord(actor).seed,
					actor.key,
					this.carrierCondition(actor.key).instanceOrdinal,
					DOMAIN.TRAFFIC_ENGAGEMENT,
				),
				{
					assaultAlreadyCharged: assaultCharged(this.legalStatus(), actor.key),
					byPilot: true,
				},
			);
		}
		if (!engagement.struckOnce) this.hailTrafficCarrier(actor);
		const before = engagement.condition;
		engagement = {
			...provoke(engagement),
			struckOnce: true,
			condition: applyDamage(
				before,
				MISSILE.damage,
				sideStruck(engagement.flight.nose, sub(missile.pos, target.pos)),
			),
		};
		if (!isAlive(engagement.condition))
			this.destroyTrafficCarrier(actor, engagement);
		else {
			if (engagement.condition.hull < before.hull)
				this.divertTrafficCarrier(actor, engagement);
			this.trafficEngagements.set(actor.key, engagement);
		}
	}

	/** Step the encounter, land return fire, and record its end. */
	private stepRaider(
		dt: number,
		shot: PlayerShot,
		solids: readonly AvoidSphere[],
	) {
		const current = this.leg.encounter;
		if (!current) return;
		this.encounterFit(current);
		const encounter = current;
		const { name } = encounter;
		const step = stepEncounter(encounter, {
			gameTime: this.world.gameTime,
			dt,
			inCruise: this.leg.regime === "cruise",
			pilot: {
				ship: this.world.ship,
				nose: this.nose(),
				aimOrigin: this.weaponOrigin(),
				// The gimballed beam, not the boresight (#324).
				aimNose: this.beamAim(),
				hull: this.condition.hull,
				// The raider's assist holds speed in the player's frame (#324) —
				// the frame the player's own assist holds, relay's included (#515),
				// and shares its acceleration as the player's does (#529).
				frame: this.assistFrameMotion(dt),
				// What it steers clear of (node #665), read with the frame.
				solids,
			},
			shot,
		});
		this.leg.encounter = step.encounter;
		this.leg.encounterView = step.contact;
		this.leg.raiderFiring = step.raiderHit !== null;
		if (step.raiderHit) this.leg.struckFor = STRUCK_FLASH_S;
		if (step.drop) this.dropOut(`interdicted by ${name}`);
		if (step.raiderHit)
			this.takeDamage(
				step.raiderHit.amount,
				step.raiderHit.side,
				`fired on by ${name}`,
				{ kind: "gunfire", name },
			);
		if (step.encounter.phase === "over")
			this.endEncounter(encounter, step.encounter, step.wreck, undefined);
	}

	/**
	 * An encounter that has ended (#324): a kill is the Raider slot's world-state // glossary-ignore: slot
	 * destruction, which schedules its replacement, and the wreck drops its
	 * cargo; then the end is said and the raider is gone. One method for the
	 * duel step's end and a collision's kill (node #664), so the two cannot
	 * drift — the kill pays or not by `cause`, the gun's when absent.
	 */
	private endEncounter(
		encounter: Encounter,
		ended: Encounter,
		wreck: { pos: Vec3; vel: Vec3 } | null,
		cause: Provenance | undefined,
	) {
		const { name } = encounter;
		if (ended.end === "destroyed" && wreck) {
			const record = this.world.system.record;
			const now = this.world.gameTime;
			// The relay's defender (#515) fills a Raider slot, so it is // glossary-ignore: slot
			// priced here too.
			this.applyCarrierTransition(
				encounter.slot.key,
				raiderDestruction(record.index, now, cause),
				RAIDER_HULL_ID,
			);
			this.leg.canisters = [
				...this.leg.canisters,
				...dropCanisters({
					systemSeed: record.seed,
					government: record.government,
					key: encounter.slot.key,
					killedAt: now,
					pos: wreck.pos,
					vel: wreck.vel,
					frameVel: this.localFrame(),
					// The body the kill happened beside owns the frame these rest
					// in, so they keep station with it after the player leaves.
					frameBodyId: this.frameBody?.id ?? null,
				}),
				...dropFittingCanister(
					{
						systemSeed: record.seed,
						government: record.government,
						key: encounter.slot.key,
						killedAt: now,
						pos: wreck.pos,
						vel: wreck.vel,
						frameVel: this.localFrame(),
						frameBodyId: this.frameBody?.id ?? null,
					},
					npcFittingDrop(
						this.encounterFit(encounter),
						this.npcFitSeedFor(encounter.slot.key),
					),
				),
			];
			this.detonate({
				key: encounter.slot.key,
				pos: wreck.pos,
				vel: wreck.vel,
				reachKm: HULL_REACH_KM[RAIDER_HULL_ID],
			});
		}
		const notice = ended.end ? ENCOUNTER_END_NOTICE[ended.end] : null;
		// A pilot the same tick killed keeps "ship destroyed" as the line.
		if (notice && !this.dead) this.leg.lastExit = notice(name);
		this.leg.encounter = null;
		this.leg.encounterView = null;
		// A raider that fired on its last step would otherwise leave the cue
		// red until the next encounter's first step.
		this.leg.raiderFiring = false;
	}

	/**
	 * Whether a raider slot can field a raider now (#324 part d): operational
	 * in world state at this game time. A destroyed or repairing slot is no
	 * route threat.
	 */
	private readonly slotOperational = (key: CarrierKey): boolean =>
		this.carrierCondition(key).condition === "operational";

	/** The exact translating frame held at death, including relay fights. */
	deathFrameId(): string {
		return this.assistFrameSource().frameId;
	}
	/** Live wreck instances at one clock; neither a lead nor a discovery write. */
	derelictsAt(at = this.world.gameTime) {
		return liveDerelicts(this.commerceWorld, this.world.system, at);
	}
	private stepDerelictFinding() {
		const floor = identifyRangeKm(equipmentNames(this.commander.loadout));
		if (!this.wreckReadings().some((w) => !w.identified && w.km <= floor))
			return;
		const outcome = applyHoldEvent(this.holdings(), this.commerceWorld, {
			kind: "derelict-identify",
			system: this.world.system,
			shipPos: this.world.ship.pos,
			at: this.world.gameTime,
		});
		if (outcome.signals.identifiedWreck) {
			this.adoptHoldings(outcome);
			this.leg.lastExit = "derelict identified";
		}
	}
	private wreckReadings() {
		const modules = equipmentNames(this.commander.loadout);
		const { signalRangeKm } = this.scannerFigures();
		const slots = derelictReadings(
			this.commerceWorld,
			this.world.system,
			this.world.ship.pos,
			modules,
			this.world.gameTime,
			signalRangeKm,
		);
		const lost = missingShipmentReading(
			this.lostWreck(),
			this.world.ship.pos,
			modules,
			signalRangeKm,
		);
		return lost ? [...slots, lost] : slots;
	}
	private lostWreck() {
		return missingShipmentWreck(
			this.commerceWorld,
			this.world.system,
			this.world.gameTime,
		);
	}
	private wrecksInScene() {
		const lost = this.lostWreck();
		return lost ? [...this.derelictsAt(), lost] : this.derelictsAt();
	}
	private syncWreckContacts() {
		const live = new Set<CarrierKey>();
		for (const w of this.wreckReadings()) {
			const fresh = wreckContact(w);
			if (!fresh) continue;
			live.add(w.key);
			const contact = this.wreckContacts.get(w.key);
			if (contact) Object.assign(contact, fresh);
			else {
				this.wreckContacts.set(w.key, fresh);
				this.registerContact(fresh);
				this.leg.selectableCache = null;
			}
		}
		for (const [key, contact] of this.wreckContacts) {
			if (live.has(key)) continue;
			this.dropWreckContact(key, contact);
		}
	}
	private dropWreckContact(key: CarrierKey, contact: DisplayContact) {
		this.unregisterContact(contact);
		this.wreckContacts.delete(key);
		this.leg.selectableCache = null;
		if (this.targetId === key) this.targetId = null;
	}
	private wreckCue(): WreckCue | null {
		if (this.dock.phase === "docked") return null;
		const w = cueReading(this.wreckReadings(), this.targetId);
		if (!w) return null;
		const dir = directionTo(this.world.ship.pos, w.pose.pos);
		return {
			identified: w.identified,
			strength: w.signal?.strength ?? 0,
			offNoseDeg: dir ? (angleOffNose(dir, this.nose()) * 180) / Math.PI : 0,
			arrowDeg: targetArrowBearingDeg(
				this.world.ship.pos,
				w.pose.pos,
				this.orientation,
			),
			region: derelictRegion(this.world.system, w.pose),
			km: w.identified ? w.km : null,
			observed: "observed" in w ? w.observed : undefined,
		};
	}
	private derelictSolids(dt: number) {
		return this.wrecksInScene().map(({ key, pose: start, poseAt }) => {
			const end = poseAt(this.world.gameTime + dt);
			return {
				id: key,
				motion: {
					primitives: this.hullSolidOf(start.hull),
					start: shipPose(start.pos, start.nose, start.up),
					end: shipPose(end.pos, end.nose, end.up),
					velStart: start.vel,
					velEnd: end.vel,
				},
			};
		});
	}
	private spendScoopCharge() {
		this.condition = {
			...this.condition,
			energy: Math.max(0, this.condition.energy - CANISTER_SCOOP_CHARGE_E),
		};
	}
	private stepDerelictScoops() {
		if (this.leg.regime === "cruise" || this.dock.phase !== "flying") return;
		const gear = this.flownCapacity();
		for (const { key, row, pose } of this.wrecksInScene())
			for (let i = 0; i < row.containers.length; i++) {
				const container = tetherPose(pose, i);
				const bankE = this.condition.energy;
				if (scoopAttempt(container, this.world.ship, gear, bankE) === "out")
					continue;
				const outcome = applyHoldEvent(this.holdings(), this.commerceWorld, {
					kind: "wreck-scoop",
					key,
					galaxyIndex: this.world.galaxy.index,
					instanceOrdinal: row.instanceOrdinal,
					containerIndex: i,
					at: this.world.gameTime,
					container,
					ship: this.world.ship,
					gear,
					bankE,
				});
				this.adoptHoldings(outcome);
				const tried = outcome.signals.wreckScoop;
				if (!tried) continue;
				if (tried.tonnes > 0 || tried.data) this.spendScoopCharge();
				const event = {
					...tried,
					// Notice dedupe key only; the wreck stays on its persisted row.
					canisterId: key + ":" + row.instanceOrdinal + ":" + i,
					accepted: tried.tonnes > 0 || !!tried.data,
				};
				const next = nextScoopNotice(this.leg.scoop, event);
				this.leg.scoop = next.notice;
				this.leg.lastExit = tried.refusal ?? scoopExit(event);
				if (next.cue) this.play(next.cue);
			}
	}
	private disposeDrawnDerelict(drawn: {
		root: THREE.Group;
		containers: Map<number, THREE.Mesh>;
	}) {
		disposeDerelict(drawn.root);
		for (const mesh of drawn.containers.values()) disposeWreckContainer(mesh);
	}
	private updateDerelictPresentation(camPos: Vec3) {
		this.syncWreckContacts();
		const live = new Set<string>();
		for (const { key, row, pose } of this.wrecksInScene()) {
			const id = key + ":" + row.instanceOrdinal;
			live.add(id);
			let drawn = this.derelictMeshes.get(id);
			const distance = length(sub(pose.pos, camPos));
			if (!drawn) {
				drawn = {
					root: buildDerelictMesh(pose.hull),
					containers: new Map(),
					layer: "far",
				};
				this.derelictMeshes.set(id, drawn);
			}
			const layer = layerFor(drawn.layer, distance);
			drawn.layer = layer;
			const k = scaleFor(layer);
			(layer === "near" ? this.nearScene : this.farScene).add(drawn.root);
			const relative = sub(pose.pos, camPos);
			drawn.root.position.set(relative.x * k, relative.y * k, relative.z * k);
			drawn.root.scale.setScalar(k);
			drawn.root.quaternion.copy(
				this.shotRotation({ forward: pose.nose, up: pose.up } as ShotCamera),
			);
			// Seeing the instance pins its contents, without writing discovery.
			if (distance < NEAR_FAR_KM && !row.stored)
				this.adoptWorld(
					materializeDerelict(
						this.commerceWorld,
						this.world.galaxy.index,
						key,
						this.world.gameTime,
					),
				);
			for (let i = 0; i < row.containers.length; i++) {
				const item = row.containers[i];
				let mesh = drawn.containers.get(i);
				if (item.left <= 0) {
					if (mesh) {
						disposeWreckContainer(mesh);
						drawn.containers.delete(i);
					}
					continue;
				}
				if (!mesh) {
					mesh = buildWreckContainer(tetherOffset(pose.hull, i));
					drawn.containers.set(i, mesh);
				}
				const c = tetherPose(pose, i);
				const p = sub(c.pos, camPos);
				mesh.position.set(p.x * k, p.y * k, p.z * k);
				mesh.scale.setScalar(k);
				(layer === "near" ? this.nearScene : this.farScene).add(mesh);
			}
		}
		for (const [id, drawn] of this.derelictMeshes)
			if (!live.has(id)) {
				this.disposeDrawnDerelict(drawn);
				this.derelictMeshes.delete(id);
			}
	}
	private stepCargoCanisters(dt: number) {
		if (this.leg.canisters.length === 0) return;
		// `stepCanisters` owns the order (scoop, then drift); this owns the hold.
		const step = stepCanisters({
			canisters: this.leg.canisters,
			ship: this.world.ship,
			dt,
			now: this.world.gameTime,
			// Applied per canister, inside the step: a second canister scooped
			// in the same step is judged against the hold the first one left.
			accept: (canister) => {
				const before = this.holdings();
				const outcome = applyHoldEvent(before, this.commerceWorld, {
					kind: "scoop",
					commodity: canister.commodity,
					tonnes: canister.tonnes,
					fitting: canister.fitting,
				});
				if (outcome.holdings === before) return 0;
				// The adopt point saves an accepted canister (#631): one dirty
				// mark per canister rather than one per step, which the store's
				// debounce reads as the same instant.
				this.adoptHoldings(outcome);
				this.spendScoopCharge();
				if (canister.fitting) return 1;
				// What went aboard, read off the hold: a tonne good, so exact.
				return (
					(outcome.holdings.commander.cargo[canister.commodity] ?? 0) -
					(before.commander.cargo[canister.commodity] ?? 0)
				);
			},
			// Each canister's own frame, as it stands (#324), across the step
			// (#529). Not `localFrame()`: that is the *observer's* nearest body,
			// so a pilot who flies past `NEAR_FAR_KM` would drop every canister at
			// the station to star rest and lose them inside their five minutes
			// (sage #355).
			frameFor: (canister) =>
				this.frameMotion(this.bodyFrameSource(canister.frameBodyId), dt),
			gear: this.flownCapacity(),
			bankE: () => this.condition.energy,
		});
		this.leg.canisters = step.kept;
		// A refused notice stands while the ship is beside the canister, and a
		// later notice replaces it as usual.
		for (const { canister, accepted, tonnes, refusal } of step.scoops) {
			// A refusal reports the canister's tonnes; a take what it took and,
			// when the hold could not take it all, what is left (H11).
			const event = {
				canisterId: canister.id,
				commodity: canister.commodity,
				tonnes: accepted ? tonnes : canister.tonnes,
				accepted,
				leftT: accepted ? canister.tonnes - tonnes : undefined,
				refusal: refusal ? SCOOP_REFUSAL_TEXT[refusal] : undefined,
			};
			// The exit line and the glass: the canister disappearing is what
			// expiring and flying past also look like, so the event needs to say
			// which of the three it was. `nextScoopNotice` owns when a notice
			// stands, re-arms or sounds.
			const next = nextScoopNotice(this.leg.scoop, event);
			if (next.notice !== this.leg.scoop) this.leg.lastExit = scoopExit(event);
			this.leg.scoop = next.notice;
			if (next.cue) this.play(next.cue);
		}
	}

	/**
	 * Give every live canister a selectable contact, and take it back when the
	 * canister is scooped or expires (#324, the principal's ruling after the
	 * fifth playtest — "targetable, keep 5 min"). A canister was a green diamond
	 * with a range label and nothing else: it could not be selected, so the
	 * approach had no range or closing readout to fly by, and the lifetime was
	 * never the complaint.
	 *
	 * Stepped every frame rather than beside the drop, and deliberately **not**
	 * inside `stepCargoCanisters`, which returns early on an empty list — an
	 * empty list is exactly when the last contact has to go.
	 */
	private syncCargoContacts() {
		for (const canister of this.leg.canisters) {
			const known = this.cargoContacts.get(canister.id);
			if (known) {
				// `driftCanister` returns a new canister each step, so these are
				// assignments and not a mutation of a shared vector.
				known.pos = canister.pos;
				known.velocity = canister.vel;
				continue;
			}
			const contact: DisplayContact = {
				id: canister.id,
				name: canister.commodity.toUpperCase(),
				kind: "cargo",
				pos: canister.pos,
				velocity: canister.vel,
				radiusKm: CANISTER_RADIUS_KM,
				color: CARGO_CONTACT_COLOUR,
				standing: null,
				scannerClass: "unknown",
			};
			this.cargoContacts.set(canister.id, contact);
			this.registerContact(contact);
			this.leg.selectableCache = null;
		}
		if (this.cargoContacts.size === this.leg.canisters.length) return;
		const live = new Set(this.leg.canisters.map((canister) => canister.id));
		for (const [id, contact] of this.cargoContacts) {
			if (live.has(id)) continue;
			this.unregisterContact(contact);
			this.cargoContacts.delete(id);
			this.leg.selectableCache = null;
			// A lock on a canister that no longer exists would resolve through
			// `bodyFor` to nothing and leave the panel naming a gap.
			if (this.targetId === id) this.targetId = null;
		}
	}

	/** Draw the leg's encounter, if the leg has none running. */
	private scheduleLegEncounter() {
		// #530 D6: no raider interdicts the opening's scripted cruise. The next
		// leg after it rolls as a player meets it.
		if (this.combatRig || RAIDERS_OFF || this.openingActive) return;
		if (this.leg.encounter && this.leg.encounter.phase !== "over") return;
		const record = this.world.system.record;
		const now = this.world.gameTime;
		const leg = Math.floor(now);
		// #43: the relay's dial on this leg — `law` unless the leg's target is the
		// station the relay watches.
		const detection = this.relayDetectionNow();
		this.leg.encounter =
			scheduleEncounter(
				this.slotOperational,
				record.index,
				record,
				leg,
				now,
				detection,
			) ??
			(RAIDER_PLAYTEST
				? forceEncounter(
						this.slotOperational,
						record.index,
						record.government,
						PLAYTEST_BEARINGS[leg % PLAYTEST_BEARINGS.length],
						now + 5,
						30,
					)
				: null);
	}

	/**
	 * A raider on demand, `inS` seconds from now — for a probe, or for a pilot
	 * at the console (`__seelite.forceRaider("ahead")`). The player must be in
	 * cruise from now until it appears: leaving cruise first ends it as missed.
	 */
	forceRaider(bearing: EncounterBearing = "behind", inS = 1, rangeKm = 30) {
		const record = this.world.system.record;
		this.leg.encounter = forceEncounter(
			this.slotOperational,
			record.index,
			record.government,
			bearing,
			this.world.gameTime + inS,
			rangeKm,
		);
	}

	/** Place the raider's hull and contact, or take them away. */
	private updateEncounterPresentation(cameraPos: Vec3) {
		const view = this.leg.encounterView;
		const contact = this.raiderContact;
		if (!view) {
			if (this.raiderListed) {
				this.unregisterContact(contact);
				this.raiderListed = false;
				this.leg.selectableCache = null;
				// A target that is no longer in the world would throw in
				// `velocityOf` on the next cruise frame.
				if (this.targetId === contact.id) this.targetId = null;
			}
			this.raiderMesh.removeFromParent();
			return;
		}
		contact.id = view.key;
		contact.name = view.name;
		contact.pos.x = view.pos.x;
		contact.pos.y = view.pos.y;
		contact.pos.z = view.pos.z;
		contact.velocity.x = view.vel.x;
		contact.velocity.y = view.vel.y;
		contact.velocity.z = view.vel.z;
		if (!this.raiderListed) {
			this.registerContact(contact);
			this.raiderListed = true;
			this.leg.selectableCache = null;
		}
		if (!this.raiderMesh.parent) this.nearScene.add(this.raiderMesh);
		this.raiderMesh.position.set(
			view.pos.x - cameraPos.x,
			view.pos.y - cameraPos.y,
			view.pos.z - cameraPos.z,
		);
		this.trafficQuaternion(view, this.raiderMesh.quaternion);
	}

	/** #43: the relay's plan for the system the ship is in, cached by system. */
	private currentRelayPlan(): RelayPlan | null {
		const { record, contents } = this.world.system;
		if (this.relayPlanSystem !== record.index) {
			this.relayPlanSystem = record.index;
			// #351: an inactive relay is absent — no plan, so nothing below draws,
			// reads or dials it.
			this.relayPlanCache = relayActive(record)
				? relayPlan(contents, record.seed)
				: null;
		}
		return this.relayPlanCache;
	}

	/**
	 * #43: read the relay this frame, identify it inside its range, and land
	 * the player's shot on it.
	 *
	 * Identification is a knowledge write through `observe`, so the row rides
	 * the save the way a docking report does. The shot is the beam test the
	 * duel uses (`playerLaserHit`) against the relay's own hull sphere, from
	 * the gimballed aim the duel fires along. The kill is the slot's `destroy`
	 * through `applyCarrierTransition`, the one writer every carrier
	 * transition in the game goes through.
	 */
	private stepRelay(shot: PlayerShot, dt: number) {
		const plan = this.currentRelayPlan();
		if (!plan) {
			this.relayView = null;
			this.tenderView = null;
			return;
		}
		const { record, contents } = this.world.system;
		const now = this.world.gameTime;
		const key = relaySlot(record.index).key;
		const pos = relayPosition(plan, contents, now);
		const vel = relayVelocity(plan, contents, now);
		// **#481: reading a relay at all is the bought module's, and the gate is
		// on the *reading* rather than on the cue.** `relayScannerFitted` is the
		// rule and `pirate-relay.ts` states it once; this is where it is applied.
		//
		// **It takes two reads because a relay can be known already.**
		// Nulling the signal alone stops the cue and stops the identification
		// write below — but `identified` also comes out of the knowledge
		// envelope, and a commander who identified a relay under the free
		// regime this node ends would keep the contact and the target with no
		// module and no cue. `relayIdentified` is that gated read, and it lives
		// in the relay's module so the Galaxy Map's station card inherits it
		// rather than re-deriving it. The row itself is never unwritten: the
		// relay goes dark and what was found is found again when the module is
		// back.
		//
		// What stays ungated is everything the relay *does*: its mesh, the shot
		// that can destroy it, and `relayDetectionNow`'s dial on the watched
		// route.
		const owned = equipmentNames(this.commander.loadout);
		const signal = relayScannerFitted(owned)
			? relaySignal(
					this.world.ship.pos,
					pos,
					this.scannerFigures().signalRangeKm,
				)
			: null;
		let identified = relayIdentified(
			owned,
			readKnowledge(this.commerceWorld.galaxies[record.galaxy], key),
		);
		if (!identified && signal && signal.km <= RELAY_IDENTIFY_RANGE_KM) {
			this.commerceWorld = observe(
				this.commerceWorld,
				record.galaxy,
				key,
				now,
				"identification",
			);
			this.saveDirty();
			identified = true;
			this.leg.lastExit = "pirate relay identified";
		}
		const carrier = this.carrierCondition(key);
		if (carrier.instanceOrdinal !== this.relayHullInstance) {
			this.relayHullInstance = carrier.instanceOrdinal;
			this.relayHull = RELAY_INTEGRITY;
		}
		if (
			carrier.condition === "operational" &&
			shot.fired &&
			shot.damage > 0 &&
			relayInSights(this.weaponOrigin(), this.beamAim(), pos)
		) {
			this.relayHull = Math.max(0, this.relayHull - shot.damage);
			this.callDefender(key, carrier.instanceOrdinal);
			if (this.relayHull === 0) {
				// No hull row and no gun: it pays in the Bounty, not on the Ladder.
				this.applyCarrierTransition(
					key,
					relayDestruction(record.index, now, plan.watchedStationId),
					null,
				);
				this.detonate({ key, pos, vel, reachKm: RELAY_HIT_RADIUS_KM });
				this.leg.lastExit = "pirate relay destroyed";
			}
		}
		this.relayView = {
			key,
			pos,
			vel,
			condition: this.carrierCondition(key).condition,
			identified,
			signal,
			watched:
				this.world.system.byId.get(plan.watchedStationId)?.name ??
				plan.watchedStationId,
		};
		this.stepTender(shot, plan, carrier, dt);
	}

	/**
	 * #351: the relay's repair tender — there while the relay is being replaced
	 * and the tender's own slot is operational, flown in from its entry point
	 * and parked at the wreck. The shot is the relay's beam test against the
	 * tug's hull sphere; the kill is the tender's `destroy` and the relay's
	 * set-back, both through `applyCarrierTransition`, so both are saved.
	 *
	 * **Not gated on the long-range scanner.** The tender is a ship, found the
	 * way ships are — by the scanner every hull carries — and #479's gate is on
	 * *reading the relay*, which the tender does not need.
	 * The counter-case is that a parked tender marks where the wreck is for a
	 * pilot with no module. It exists only while a destroyed relay is being
	 * repaired, and in the game only the player destroys a relay. The shot is
	 * ungated, but an unfitted pilot has no cue, contact or marker to find an
	 * 83 m object by, so the pilot a tender would inform has in practice
	 * already found the relay — and what it reveals is a wreck, not a working
	 * relay.
	 */
	private stepTender(
		shot: PlayerShot,
		plan: RelayPlan,
		/** The relay's condition as `stepRelay` read it this frame. */
		relay: EffectiveCarrier,
		dt: number,
	) {
		const { record } = this.world.system;
		const now = this.world.gameTime;
		const key = relayTenderSlot(record.index).key;
		const tender = this.carrierCondition(key);
		const since = tenderPresentSince(relay, tender, now);
		if (since === null) {
			this.tenderView = null;
			return;
		}
		// A new arrival is a new visit, and a new visit starts whole: a tender that
		// left when the last repair completed keeps its slot's ordinal, so the
		// ordinal cannot say so (sage #507 round 2). The entry direction is the
		// system's, so neither is rebuilt per frame.
		let view = this.tenderView;
		if (!view || view.key !== key || view.since !== since) {
			view = { key, since, entry: tenderEntry(record.seed) };
			this.tenderCondition = fullCondition(RELAY_TENDER_HULL_ID);
		}
		this.tenderView = view;
		// Its shields recharge on the duel's rule: the tug never fires, so the
		// step is recovery only, and a pause in the pilot's fire lets them back.
		this.tenderCondition = stepCondition(
			this.tenderCondition,
			dt,
			false,
		).condition;
		const { pos, vel } = this.tenderNow(view, plan);
		if (
			shot.fired &&
			shot.damage > 0 &&
			tenderInSights(this.weaponOrigin(), this.beamAim(), pos)
		) {
			// The pool the shot meets is the side it comes from, as a raider's: the
			// tug faces the wreck, nose along `-entry`.
			this.tenderCondition = applyDamage(
				this.tenderCondition,
				shot.damage,
				sideStruck(scale(view.entry, -1), sub(this.cameraPos(), pos)),
			);
			// #511 D5: the tender calls on the relay's rule. A visit is its own
			// target instance, for the reason a visit starts whole above.
			this.callDefender(
				key,
				tenderVisitInstance(tender.instanceOrdinal, since),
			);
			if (!isAlive(this.tenderCondition)) {
				// Unarmed, so it pays 0 (#562 D4); priced rather than skipped so
				// every kill path reads the same. The relay's set-back rides the
				// same hull, which only a player's destroy reads.
				for (const t of tenderKill(record.index, now, plan.watchedStationId))
					this.applyCarrierTransition(t.key, t.event, RELAY_TENDER_HULL_ID);
				this.detonate({
					key,
					pos,
					vel,
					reachKm: HULL_REACH_KM[RELAY_TENDER_HULL_ID],
				});
				this.leg.lastExit = "relay tender destroyed";
				this.tenderView = null;
			}
		}
	}

	/**
	 * #515: a hit on the relay or its tender calls a raider (#511), unless one
	 * is already called, the last call sent nobody, or any encounter is live —
	 * `answerHit` owns that rule. Called here, after `stepRaider` has run
	 * for the frame, so the new encounter is first stepped on the next one.
	 */
	private callDefender(target: CarrierKey, instance: number) {
		if (this.combatRig || RAIDERS_OFF || this.openingActive) return;
		const record = this.world.system.record;
		const now = this.world.gameTime;
		const answer = answerHit(
			this.defenderWatches,
			{ target, instance },
			this.leg.encounter !== null && this.leg.encounter.phase !== "over",
			(ordinal) =>
				defenderEncounter(this.slotOperational, record.index, record, {
					target,
					instance,
					ordinal,
					calledAtS: now,
				}),
		);
		this.defenderWatches = answer.watches;
		if (answer.encounter) this.leg.encounter = answer.encounter;
	}

	/** The tender where the clock stands now, for `relayNow`'s reason: it rides
	 *  the relay's frame, which moves tens of kilometres a second. */
	private tenderNow(
		v: { since: number; entry: Vec3 },
		plan: RelayPlan,
	): { pos: Vec3; vel: Vec3 } {
		const { contents } = this.world.system;
		const now = this.world.gameTime;
		const { offset, vel } = tenderOffset(v.entry, now - v.since);
		return {
			pos: add(relayPosition(plan, contents, now), offset),
			vel: add(relayVelocity(plan, contents, now), vel),
		};
	}

	/** #351: place the tender's mesh and contact, or take them away. A ship,
	 *  listed whenever it is there, nose toward the wreck. */
	private updateTenderPresentation(cameraPos: Vec3) {
		const v = this.tenderView;
		const plan = this.currentRelayPlan();
		const contact = this.tenderContact;
		if (!v || !plan) {
			if (this.tenderListed) {
				this.unregisterContact(contact);
				this.tenderListed = false;
				this.leg.selectableCache = null;
				if (this.targetId === contact.id) this.targetId = null;
			}
			this.tenderMesh.removeFromParent();
			return;
		}
		const { pos, vel } = this.tenderNow(v, plan);
		contact.id = v.key;
		contact.pos.x = pos.x;
		contact.pos.y = pos.y;
		contact.pos.z = pos.z;
		contact.velocity.x = vel.x;
		contact.velocity.y = vel.y;
		contact.velocity.z = vel.z;
		if (!this.tenderListed) {
			this.registerContact(contact);
			this.tenderListed = true;
			this.leg.selectableCache = null;
		}
		const root = this.tenderMesh;
		if (!root.parent) this.nearScene.add(root);
		root.position.set(
			pos.x - cameraPos.x,
			pos.y - cameraPos.y,
			pos.z - cameraPos.z,
		);
		this.trafficQuaternion({ nose: scale(v.entry, -1) }, root.quaternion);
	}

	/** #43, #351: the relay's and its tender's Communications lines, or none
	 *  where the relay is inactive. */
	private relayLogLines(): RaiderLogLine[] {
		if (!this.currentRelayPlan()) return [];
		const { galaxy, index } = this.world.system.record;
		const env = this.commerceWorld.galaxies[galaxy];
		const now = this.world.gameTime;
		return [...relayLog(env, index, now), ...tenderLog(env, index, now)];
	}

	/** #43: what the glass shows of the relay, or null with nothing to show. */
	private relayCue(): RelayCue | null {
		const v = this.relayView;
		// Inside the signal's range only, identified or not: an identified relay a
		// system away is the Navigation list's to find, not a cue to carry.
		if (!v?.signal) return null;
		// **Not while docked** (#508 F3): the station console is the whole view
		// then, and the cue drew over its corner and hid the station's name.
		if (this.dock.phase === "docked") return null;
		// At the clock as it stands, for `relayNow`'s reason: the cue is what
		// the pilot steers by, and read from the frame start it put the relay
		// 0.9 km off at 4.9 km in one capture.
		const { pos } = this.relayNow(v);
		const dir = directionTo(this.world.ship.pos, pos);
		const offNoseDeg = dir
			? (angleOffNose(dir, this.nose()) * 180) / Math.PI
			: 0;
		return {
			phase: !v.identified
				? "signal"
				: v.condition === "operational"
					? "identified"
					: "down",
			strength: v.signal?.strength ?? 0,
			offNoseDeg,
			arrowDeg: targetArrowBearingDeg(
				this.world.ship.pos,
				pos,
				this.orientation,
			),
			watched: v.watched,
			km: v.identified ? length(sub(pos, this.world.ship.pos)) : null,
			condition: v.condition,
		};
	}

	/** #43: place the relay's mesh and contact, or take them away. The contact
	 *  is listed only once identified; the mesh is drawn whenever the relay is
	 *  read, because it is a physical thing whether or not it has been found. */
	private updateRelayPresentation(cameraPos: Vec3) {
		const v = this.relayView;
		const contact = this.relayContact;
		const delist = () => {
			if (!this.relayListed) return;
			this.unregisterContact(contact);
			this.relayListed = false;
			this.leg.selectableCache = null;
			if (this.targetId === contact.id) this.targetId = null;
		};
		if (!v) {
			delist();
			this.relayMesh.root.removeFromParent();
			return;
		}
		if (!v.identified || contact.id !== v.key) delist();
		// **At the clock as it stands now, not at the frame's start.** The step
		// read the relay before the flight advanced the ship, and a relay on a
		// station's orbit moves tens of kilometres a second — so a contact and
		// a mesh placed from that reading sit kilometres behind the relay
		// beside a ship that has moved on. Bodies are placed the same way, from
		// the clock, by `advanceSystem`.
		const { pos, vel } = this.relayNow(v);
		contact.id = v.key;
		// The Target panel names a wreck's condition rather than HOSTILE (Q12).
		contact.condition = v.condition;
		contact.pos.x = pos.x;
		contact.pos.y = pos.y;
		contact.pos.z = pos.z;
		contact.velocity.x = vel.x;
		contact.velocity.y = vel.y;
		contact.velocity.z = vel.z;
		if (v.identified && !this.relayListed) {
			this.registerContact(contact);
			this.relayListed = true;
			this.leg.selectableCache = null;
		}
		const root = this.relayMesh.root;
		if (!root.parent) this.nearScene.add(root);
		if (root.userData.condition !== v.condition)
			this.relayMesh.setCondition(v.condition);
		root.position.set(
			pos.x - cameraPos.x,
			pos.y - cameraPos.y,
			pos.z - cameraPos.z,
		);
	}

	/** The relay where the clock stands now, or the frame-start reading when
	 *  the plan is gone (a jump between the step and the render). */
	private relayNow(v: RelayView): { pos: Vec3; vel: Vec3 } {
		const plan = this.currentRelayPlan();
		if (!plan) return { pos: v.pos, vel: v.vel };
		const { contents } = this.world.system;
		const now = this.world.gameTime;
		return {
			pos: relayPosition(plan, contents, now),
			vel: relayVelocity(plan, contents, now),
		};
	}

	/**
	 * The relay's velocity at `gameTime`, for a frame stepped across it (#529);
	 * the frame-start reading when the plan is gone, as `relayNow`'s is.
	 *
	 * **Its acceleration is an orbit's, so it is a frame a ship may share with
	 * the assist off.** `relayPosition` composes the parent planet's orbit and
	 * the relay's own around it exactly as `placeBodies` composes a station's,
	 * and its off-plane offset is a constant, which accelerates nothing. So the
	 * relay's change of velocity is the same gravity a station's is, and
	 * `FrameMotion`'s argument for sharing it holds unchanged.
	 */
	private relayVelocityAt(v: RelayView, gameTime: number): Vec3 {
		const plan = this.currentRelayPlan();
		return plan
			? relayVelocity(plan, this.world.system.contents, gameTime)
			: v.vel;
	}

	/** #43: the relay as a probe reads it. */
	relayReadout() {
		const plan = this.currentRelayPlan();
		return {
			active: plan !== null,
			plan,
			// The relay where the clock stands, for the same reason the
			// presentation reads it there: a probe aiming at the frame-start
			// reading aims kilometres behind it.
			view: this.relayView && {
				...this.relayView,
				...this.relayNow(this.relayView),
			},
			hull: this.relayHull,
			listed: this.relayListed,
			detection: this.relayDetectionNow(),
			// #515: what the relay and its tender have called this visit.
			defenderWatches: this.defenderWatches,
			// #351: the repair tender, where the clock stands, while it is there.
			tender:
				this.tenderView && plan
					? {
							key: this.tenderView.key,
							since: this.tenderView.since,
							...this.tenderNow(this.tenderView, plan),
							hull: this.tenderCondition.hull,
							fore: this.tenderCondition.fore,
							aft: this.tenderCondition.aft,
							listed: this.tenderListed,
							drawn: this.tenderMesh.parent !== null,
						}
					: null,
		};
	}

	/** #43: the relay's dial on a leg to the selected target, as it stands.
	 *  One expression, read by the scheduler and by the probe readout. */
	private relayDetectionNow(): RouteDetection {
		const record = this.world.system.record;
		return relayDetection(
			this.currentRelayPlan(),
			this.targetId,
			this.slotOperational(relaySlot(record.index).key),
		);
	}

	/**
	 * §8's interruption: **taking damage cancels the charge.**
	 *
	 * Called from `takeDamage`, so anything that damages the ship inherits the
	 * rule by going through that instead of remembering this. Also called on a
	 * dock, which is not damage.
	 */
	cancelJumpCharge(reason: string) {
		// **The pending jump too, and that is the half the blocker turned on.**
		// A charge that has fired is already idle, so a `charging` guard alone
		// would let damage on the terminal frame report a cancellation and the
		// jump happen anyway.
		if (!charging(this.jumpCharge) && this.leg.pendingJump === null) return;
		this.jumpCharge = cancelCharge();
		this.leg.pendingJump = null;
		// Retracts what was on screen and stops both cues (D3): a sweep that
		// played on after a cancel would announce a jump that did not happen.
		this.setWitchspace(abortWitchspace(this.witchspace));
		this.jumpNotice = `jump cancelled — ${reason}`;
	}

	/**
	 * Move #532's transition to its next state and play what that move owes
	 * (D3): the hum as a wind-up begins, the sweep so its end lands on the cut,
	 * and a stop when an entry ends without a jump. Every state change goes
	 * through here, so a cue cannot be forgotten at one of the four call sites.
	 */
	private setWitchspace(next: WitchspaceState) {
		for (const cue of witchspaceCues(this.witchspace, next, WITCH_SOUND.arms))
			this.play(cue);
		this.witchspace = next;
	}

	/**
	 * The one dispatcher (#542 D3). Every cue the game plays comes through here —
	 * returned by a pure step (the gun, the scoop, the witchspace schedule, the
	 * hit delta) or named at an event (a kill, a hail) — and nothing else in
	 * `Game` calls a cue on the engine. The ship's loops are the exception by
	 * design: a loop takes a level every frame (`flight`, and `ambient` on the
	 * `?flightsound=legacy` arm), not a cue.
	 */
	private play(cue: Cue) {
		// Hits play since #545, which gave them the gate this arm once said they
		// owed: a fall is a hit only when `applyDamage` struck (`weapon-sound.ts`).
		this.audio.play(cue);
	}

	private detonate(kill: Omit<KillExplosion, "at">) {
		this.play({ kind: "explosion" });
		this.killExplosions.start({
			...kill,
			at: this.world.gameTime,
			pos: { ...kill.pos },
			vel: { ...kill.vel },
		});
	}

	/**
	 * The ship's loops each frame (#544): `flight-sound.ts` maps this frame's
	 * flight state to loop levels and regime cues, and `AudioFX.flight` plays
	 * them. After the step, so the drive and thrust shares are this frame's.
	 * On a held clock too, where the motion goes quiet and the hum stays; and
	 * under the opening, where nothing plays.
	 */
	private stepFlightSound(dt: number) {
		if (FLIGHT_SOUND.arms === "legacy") return;
		const step = flightSound(
			this.flightSoundState,
			{
				docked: !flightLive(this.dock.phase),
				regime:
					this.leg.regime === "cruise"
						? "cruise"
						: this.leg.spoolLeftS > 0
							? "spool"
							: "normal",
				spool: 1 - this.leg.spoolLeftS / SPOOL_S,
				lever: this.leg.throttle,
				drive: this.driveShare,
				rcs: Math.max(this.rotationShare, this.lateralShare),
				hullShare: this.condition.hull / this.condition.hullMax,
				cruiseSpeed: cruiseSpeedShare(
					this.leg.cruiseSpeedKms,
					this.cruiseParams.vMinKms,
					C_KMS,
					this.cruiseParams.vMaxKms,
				),
				held: this.simulationHeld,
				// The opening is silent (#544), and on #534's `duck` arm the bed is
				// gone from the cut until the pilot's hands come back.
				hushed:
					this.openingActive ||
					witchspaceHushesBed(this.witchspace, WITCH_SOUND.arms),
			},
			FLIGHT_SOUND.arms,
			dt,
		);
		this.flightSoundState = step.state;
		for (const cue of step.cues) this.play(cue);
		this.audio.flight(step.mix);
	}
	/** The flight sound's memory: last regime and the hull's heat (#544). */
	private flightSoundState: FlightSoundState = QUIET_FLIGHT;

	/** A comms line through the radio, on the console bus (#600), in the
	 *  voice of whoever says it: a station's or a carrier's id, in this
	 *  system, picks it (#604), so each sounds its own and a system draws its
	 *  own. Every line is said by someone in the system the ship is in. */
	private sayComms(id: CommsLineId, speaker?: string) {
		if (!VOICE_ARMS.comms) return;
		const system = this.world.system.record.seed;
		void sayLine(
			this.audio,
			id,
			speaker === undefined ? undefined : { system, id: speaker },
		);
	}

	/** The natural voice (#604): started by the settings row, or by
	 *  `?voices=neural`; the formant voice speaks whenever it is not ready. */
	readonly neural = new NeuralVoice();

	/** The voice row changed (#604). Natural downloads and starts; Synthesised
	 *  stops it and deletes the model and every line it kept, which is what
	 *  the row's note promises; Ask changes nothing. */
	private applyVoice(voice: "ask" | "neural" | "formant") {
		if (voice === "neural") void this.neural.start();
		else if (voice === "formant") {
			this.neural.stop();
			void deleteVoiceData();
		}
	}
	private readonly conductor = new MusicConductor(
		{
			facts: () => this.musicFacts(),
			audible: () => this.audio.audible("music"),
			send: (command) => this.music.send(command),
			preload: (load) => this.music.preload(load),
			releaseSamples: () => this.music.releaseSamples(),
			duckShip: (db) => this.audio.duck("ship", db),
			renderNumbersAhead: (phrase) => renderNumbersAhead(phrase),
			sayNumbers: (voice, room) =>
				void sayNumbers(this.audio, voice, numbersSpace(room)),
			loadWaltzVersions: () => danubeVariants(),
			nearestStation: () => {
				const nearest = this.stationsByRange()[0];
				if (!nearest) return null;
				const { record } = this.world.system;
				return {
					key: `${record.galaxy}/${record.index}/${nearest.id}`,
					id: nearest.id,
				};
			},
			stationWaltz: (id) => {
				const station = stationOf(this.world.system, id);
				const start =
					this.world.galaxy.index === 0
						? startSystem(this.world.galaxy)
						: { galaxy: 0, index: -1 };
				return stationWaltz(this.world.system.record, station.type, start);
			},
			openSound: () => this.openSoundNow(),
			saveDirty: () => this.saveDirty(),
		},
		{
			arms: DIRECTOR_ARMS,
			waltzNamed: MUSIC_ARMS.waltzNamed,
			waltzOverride: WALTZ_OVERRIDE,
		},
	);
	get musicState(): MusicState {
		return this.conductor.state;
	}
	set musicState(state: MusicState) {
		this.conductor.state = state;
	}
	get musicFirsts(): readonly MusicFirst[] {
		return this.conductor.firsts;
	}
	set musicFirsts(firsts: readonly MusicFirst[]) {
		this.conductor.firsts = firsts;
	}
	get waltzVersion(): string | null {
		return this.conductor.waltzVersion;
	}
	cueBootPiece() {
		this.conductor.cueBootPiece();
	}

	private musicFacts(): MusicFacts {
		const dock = this.dock;
		const station = dock.stationId
			? stationOf(this.world.system, dock.stationId)
			: null;
		const phase = this.leg.encounter?.phase ?? "over";
		let engaged = false;
		for (const e of this.trafficEngagements.values())
			if (e.intent === "attacker") engaged = true;
		const c = this.condition;
		return {
			dockPhase: dock.phase,
			dead: this.dead,
			openingActive: this.openingActive,
			jumping: this.witchspace.kind !== "idle" || charging(this.jumpCharge),
			computerEngaged: this.dockingComputer.engaged,
			ready: this.music.ready,
			held: this.simulationHeld || this.openingActive,
			cruise: this.leg.regime === "cruise",
			encounter: phase === "over" ? "none" : phase,
			sinceStruckS: c.sinceStruckS,
			raiderFiring: this.leg.raiderFiring,
			engaged,
			standing: this.legalStanding(),
			shieldShare: Math.min(c.fore, c.aft) / c.shieldMax,
			hullShare: c.hull / c.hullMax,
			systemSeed: this.world.system.record.seed,
			stationRole: station?.type ?? null,
			gameTimeS: this.world.gameTime,
		};
	}
	private openSoundNow: () => void = () => {};

	/** When each message tone last sounded (#546), on the wall clock: a
	 *  message's gap is a thing heard, and a held sim clock does not stop it. */
	private notifyGate: NotifyGate = QUIET_NOTIFY;

	/** A console message arrived (#546). `console-sound.ts` picks the cue. */
	private consoleNotify(tone: NotifyTone, source?: "hail") {
		const step = notifyCue(
			this.notifyGate,
			CONSOLE_SOUND.arms,
			tone,
			performance.now() / 1000,
			source,
		);
		this.notifyGate = step.gate;
		if (step.cue) this.play(step.cue);
	}

	/** A console press whose outcome the handler now knows (#546). */
	private consolePress(accepted: boolean) {
		const cue = pressCue(CONSOLE_SOUND.arms, accepted);
		if (cue) this.play(cue);
	}

	/** Walk the console cursor, and tick when it lands on another row (#546).
	 *  Every cursor path goes through here, so none can forget the tick. */
	private stepConsoleFocus(delta: number) {
		if (this.mfd?.ownsPanel) {
			this.mfd.focus(delta);
			return;
		}
		if (this.liveCockpit.stepFocus(delta)) this.consoleFocus("pad");
	}

	/** The console cursor landed on another row (#546). */
	private consoleFocus(source: "pad" | "hover") {
		const cue = focusCue(CONSOLE_SOUND.arms, source);
		if (cue) this.play(cue);
	}
	/** This step's share of full drive, drift-removing and rotation thrust. */
	private driveShare = 0;
	private lateralShare = 0;
	private rotationShare = 0;

	/**
	 * Weapons and damage, by ear (#545): this step's gun, the hits taken since
	 * the last step and the hits landed on the selected target, through
	 * `weapon-sound.ts`. Its cues play now; its loops are held in
	 * `weaponMix` for the frame loop, which silences them on a held clock.
	 *
	 * **Early in `step`, after the gun and before anything else lands damage**,
	 * so the hits it reads are what the previous step left: `step` returns from
	 * three places, and damage lands in half a dozen. Read here, every one of
	 * them is seen once, a frame later — about 17 ms, which is below what a
	 * pilot hears as late. #552 read hits as the first line of `step`; this
	 * moves the read after the gun, which it needs, and no `return` stands
	 * between the two places.
	 */
	private stepWeaponSound(dt: number, gun: { fired: boolean; sound: boolean }) {
		const target = this.selectedTargetCondition();
		const c = this.condition;
		const step = weaponSound(
			this.leg.weaponSoundState,
			{
				fired: gun.fired,
				shotSound: gun.sound,
				trigger: this.laserTriggerHeld(),
				heatLocked: c.heatLocked,
				heat: c.heat / HEAT_LOCK,
				own: {
					fore: c.fore,
					aft: c.aft,
					hull: c.hull,
					poolMax: c.shieldMax,
					sinceStruckS: c.sinceStruckS,
				},
				target:
					target && this.targetId !== null
						? {
								id: this.targetId,
								fore: target.fore,
								aft: target.aft,
								hull: target.hull,
								sinceStruckS: target.sinceStruckS,
							}
						: null,
			},
			WEAPON_SOUND.arms,
			dt,
		);
		this.leg.weaponSoundState = step.state;
		this.leg.weaponMix = step.mix;
		for (const cue of step.cues) this.play(cue);
	}

	/** Put an arrival rift behind the player ship, replacing any left over. */
	private beginArrival() {
		this.clearArrivalRift();
		this.arrivalRift = new ArrivalRift({
			pos: this.world.ship.pos,
			nose: this.nose(),
			reachKm: HULL_REACH_KM[this.flownHull],
		});
		this.nearScene.add(this.arrivalRift.object);
	}

	private clearArrivalRift() {
		if (!this.arrivalRift) return;
		this.arrivalRift.object.removeFromParent();
		disposeSubtree(this.arrivalRift.object);
		this.arrivalRift = null;
	}

	/**
	 * #195 D2's exit **without an entry**: an arrival nobody watched depart.
	 * It plays the whole exit exactly as after a jump — the flash in the dark,
	 * the tunnel out of the point and back into it, the sky unfolding, the rift
	 * opening behind the ship where it stands, and the pilot's hands held until
	 * the sky is back. Whether it is heard is #534's `arrival` arm: the exit's
	 * cues, or nothing, because there was no wind-up. **The first day opens on
	 * a cinematic** (#530) calls this, and films it from outside.
	 */
	playArrival() {
		// A charge in flight is ended first: left running, its hum and sweep play
		// on under the arrival and its next step writes an entry over the exit
		// (sage round 2 on #533).
		if (charging(this.jumpCharge) || this.leg.pendingJump !== null)
			this.cancelJumpCharge("arrival");
		this.beginArrival();
		this.setWitchspace(arriveWitchspace());
	}

	/**
	 * #195 D4's phase handle: draw the transition at `t` seconds from the cut,
	 * or give it back with `null`. The strip in the view set captures through
	 * this, because the wind-up runs on wall-clock time and an ordinary capture
	 * cannot land on the same frame twice.
	 *
	 * It holds the **drawing**, not the world: a capture that also wants the
	 * charge and the bodies still holds the clock, as every view does. For a
	 * phase before the cut with a charge running, the charge's countdown is set
	 * to match, so the HUD reads the same second the effect is drawn at. After
	 * the cut the rift has to exist, so that half is taken after a real jump or
	 * `playArrival`.
	 */
	holdWitchspace(t: number | null) {
		this.witchspaceHeldAt = t;
		if (t !== null && t < 0 && charging(this.jumpCharge))
			this.jumpCharge = {
				...this.jumpCharge,
				leftS: Math.min(JUMP_CHARGE_S, -t),
			};
	}

	/** The state drawn this frame: the held phase if one is held, else the real
	 *  one. One place, so the probe's reading and the frame cannot disagree. */
	private shownWitchspace(): WitchspaceState {
		const held = this.witchspaceHeldAt;
		return held === null ? this.witchspace : witchspaceAtPhase(held);
	}

	/** What the transition is drawing, for a probe to read by name. */
	witchspaceReading() {
		const shown = this.shownWitchspace();
		const rift = this.arrivalRift;
		return {
			state: this.witchspace.kind,
			heldAt: this.witchspaceHeldAt,
			phase: witchspacePhase(shown),
			look: witchspaceLook(shown),
			controlHeld: witchspaceControlHeld(this.witchspace),
			controlBackS: WITCHSPACE.controlBackS,
			skyZoom: this.skyZoom,
			pass: {
				inComposer: this.composer.passes.includes(this.witchspacePass),
				enabled: this.witchspacePass.enabled,
				samples: this.witchspacePass.samples,
				lens: this.witchspacePass.lens,
				...this.witchspacePass.look,
			},
			rift: rift
				? {
						inScene: rift.object.parent === this.nearScene,
						visible: rift.object.visible,
						strength: rift.strength,
						flare: rift.flare,
						radiusKm: rift.radiusKm,
						anchor: { ...rift.anchor },
					}
				: null,
		};
	}

	/**
	 * One drawn frame of the transition. The exit and a retract step here, on
	 * wall time — the entry rides the charge in `stepJumpCharge` — and the
	 * pass and the rift draw whatever the state (or a held phase) says.
	 */
	private presentWitchspace(dt: number, camPos: Vec3) {
		// #535's prologue draws the rift itself: forming out of nothing over
		// `formS`, on the opening's own shown clock so a hold draws the frame a
		// watched run does. The witchspace state is idle until the arrival.
		const opening = this.opening;
		if (opening?.shot === "forming" && this.arrivalRift) {
			const t = opening.shownBy.forming;
			// The camera's own easing, so the rift and the push-in move as one.
			this.arrivalRift.update(eased(t / OPENING.formS), t, camPos);
			return;
		}
		const held = this.witchspaceHeldAt;
		// Nothing to draw and nothing drawn: the common frame allocates nothing.
		if (
			held === null &&
			this.witchspace.kind === "idle" &&
			!this.arrivalRift &&
			!this.witchspacePass.enabled &&
			this.skyZoom === 1
		)
			return;
		if (
			held === null &&
			(this.witchspace.kind === "exit" || this.witchspace.kind === "retract")
		)
			this.setWitchspace(stepWitchspace(this.witchspace, dt));
		const shown = this.shownWitchspace();
		const look = witchspaceLook(shown);
		const phase = witchspacePhase(shown) ?? 0;
		const size = this.renderer.getSize(this.witchspaceSize);
		this.witchspacePass.apply(look, phase, size.x / Math.max(1, size.y));
		this.applySkyZoom(witchspaceSkyZoom(look.beta));
		if (!this.arrivalRift) return;
		if (held === null && this.witchspace.kind === "idle") {
			this.clearArrivalRift();
			return;
		}
		this.arrivalRift.update(look.rift, phase, camPos, look.riftFlare);
	}
	private readonly witchspaceSize = new THREE.Vector2();
	/**
	 * The arrival rift's lens (the principal's fourth flight: space bends): where
	 * the rift is on screen and its Einstein radius there, in the witchspace
	 * pass's aspect-corrected units, so the sky behind the rift bends round it.
	 * The radius is the rift's own apparent radius, scaled by its strength, so the
	 * ring the rift draws is the ring the lens makes. Every camera sits at the
	 * origin, so the rift's camera-relative position is its offset.
	 */
	private updateRiftLens() {
		const rift = this.arrivalRift;
		const strength = rift?.strength ?? 0;
		const cam = this.nearCamera;
		const pos = rift?.object.position;
		const forward = this.riftForward
			.set(0, 0, -1)
			.applyQuaternion(cam.quaternion);
		if (!rift || !pos || strength <= 0 || forward.dot(pos) <= 0) {
			this.witchspacePass.setLens(0, 0, 0);
			return;
		}
		cam.updateMatrixWorld();
		const at = this.riftNdc.copy(pos).project(cam);
		const halfTan = Math.tan((cam.fov * Math.PI) / 360);
		const einstein = (rift.radiusKm / pos.length() / halfTan) * 0.5 * strength;
		this.witchspacePass.setLens(
			at.x * 0.5 * cam.aspect,
			at.y * 0.5,
			Math.min(0.6, einstein),
		);
	}
	private readonly riftNdc = new THREE.Vector3();
	private readonly riftForward = new THREE.Vector3();

	/**
	 * #537's phase handle: the cruise look (streaks and light shift) drawn at
	 * this intensity while a view is captured, or `null` while it follows the
	 * speed. Set only by `holdCruiseLight`; the game never holds it.
	 */
	private cruiseLightHeldAt: number | null = null;
	/** The light shift's β as drawn, eased toward what the speed asks for. */
	private cruiseLightBeta = 0;
	private readonly cruiseHeading = new THREE.Vector3();

	/**
	 * Draw the cruise look at `intensity` in `[0, 1]`, or give it back with
	 * `null`. A hold draws β with no ease, so every capture lands on the same
	 * frame; the ship, the regime and the HUD are whatever the world is.
	 */
	holdCruiseLight(intensity: number | null) {
		this.cruiseLightHeldAt = intensity;
	}

	/** What the light shift is drawing, for a probe to read by name. */
	cruiseLightReading() {
		const u = this.starMaterial.uniforms;
		const h = u.uHeading.value as THREE.Vector3;
		return {
			heldAt: this.cruiseLightHeldAt,
			beta: u.uBeta.value as number,
			peakBeta: CRUISE_LIGHT.peakBeta,
			heading: { x: h.x, y: h.y, z: h.z },
		};
	}

	/**
	 * #537: the cruise sky's light shift (`light-shift.ts`), on the star
	 * backdrop alone and about the ship's heading, so the bodies, the markers
	 * and the scanner stay true. It gives way to the witchspace transition,
	 * which draws its own starbow through the sky cameras' zoom; a jump is
	 * refused in cruise, so the two only meet in a drop-out's ease.
	 */
	private presentCruiseLight(intensity: number, dt: number) {
		const held = this.cruiseLightHeldAt !== null;
		const target =
			held || this.witchspace.kind === "idle" ? cruiseBeta(intensity) : 0;
		this.cruiseLightBeta = held
			? target
			: easeBeta(this.cruiseLightBeta, target, dt);
		const u = this.starMaterial.uniforms;
		u.uBeta.value = this.cruiseLightBeta;
		if (this.cruiseLightBeta > 0)
			(u.uHeading.value as THREE.Vector3).copy(
				this.cruiseHeading.set(0, 0, -1).applyQuaternion(this.orientation),
			);
	}

	/** The sky cameras' current aberration zoom, so the projection is rebuilt
	 *  only when it moves. */
	private skyZoom = 1;

	/**
	 * #532's aberration: the backdrop, far and approach cameras take the zoom
	 * `witchspaceSkyZoom` gives, so the sky crowds forward round the nose. Not
	 * the near camera — the cabin and the hull travel with the pilot. Markers are
	 * projected with the near camera's field (`markerNdc`), so while the sky is
	 * squeezed they mark true bearings rather than the aberrated ones.
	 */
	private applySkyZoom(zoom: number) {
		if (zoom === this.skyZoom) return;
		this.skyZoom = zoom;
		for (const cam of [
			this.backdropCamera,
			this.farCamera,
			this.approachCamera,
		]) {
			cam.zoom = zoom;
			cam.updateProjectionMatrix();
		}
	}

	/**
	 * One frame of the wind-up, and the jump at the end of it.
	 *
	 * Runs before the flight step for the reason cruise's spool does not: the
	 * jump replaces the world the rest of the step would read. Doing it after
	 * would step the old system, tear it down and throw the result away — which
	 * is not wrong so much as a frame of work spent on a system nobody is in.
	 */
	private stepJumpCharge(dt: number) {
		const step = stepCharge(this.jumpCharge, dt);
		this.jumpCharge = step.charge;
		// The entry rides the charge's own countdown, so the two cannot drift;
		// a fired charge is idle, and the entry holds at the cut until the jump
		// is taken at the end of this step.
		this.setWitchspace(
			entryWitchspace(step.fired === null ? step.charge.leftS : 0),
		);
		if (step.fired === null) return;
		// **Armed, not taken.** See `pendingJump`.
		this.leg.pendingJump = step.fired;
	}

	/**
	 * The jump the wind-up armed, taken at the end of the frame it armed on.
	 *
	 * **This is sage round 3's blocker, and it was a real contradiction.** §8
	 * sells the wind-up on the ship being *vulnerable* through it and on damage
	 * cancelling the charge — but the first build fired inside `stepJumpCharge`,
	 * advanced the clock by hand and returned before `stepWorld` and
	 * `stepDocking` ran. So on the one frame that decides the jump, no flight,
	 * no damage and no dock check happened, and a failed entry on exactly that
	 * frame could not cancel anything. Round 2 made the *comment* honest about
	 * that ("a clocked frame, not a flown one"), which documented the defect
	 * instead of fixing it.
	 *
	 * Now the terminal frame is flown like any other: the charge arms this, the
	 * rest of the step runs normally — advancing the clock once, through
	 * `stepWorld`, rather than twice — and the jump is taken afterwards if it
	 * survived. `cancelJumpCharge` clears it, so a clip on the last frame stops
	 * the jump, which is what §8 says happens.
	 */
	private takePendingJump() {
		const index = this.leg.pendingJump;
		if (index === null) return;
		this.leg.pendingJump = null;
		const to = this.world.galaxy.systems.find((s) => s.index === index);
		// A destination that is not in this galaxy's records is a bug in whoever
		// began the charge, not a move to absorb quietly.
		if (!to) throw new Error(`jump fired at unknown system ${index}`);
		this.performJump(to);
		// **The frame this fires on is flown, and that is round 3's fix.** The
		// first build advanced the clock here by hand and jumped, returning
		// before `stepWorld` and `stepDocking` ran — so the one frame that
		// decides the jump had no flight, no damage and no dock check, and §8's
		// "damage cancels the charge" could not fire on it. Round 2 rewrote this
		// comment to describe that honestly, which documented the defect instead
		// of removing it; round 4 caught the description still standing after
		// round 3 removed the behaviour.
		//
		// Nothing is advanced here now. The charge is stepped, a jump is armed,
		// and the rest of the step runs normally — one clock advance, through
		// `stepWorld`, like any other frame.
	}

	/**
	 * Take the jump: spend the tank, move the world, rebuild the renderer.
	 *
	 * ## What the fuel spend is, and what it is not
	 *
	 * The tank pays the distance, and `planJump` is asked again here rather than
	 * the plan being carried through the wind-up. That is deliberate: the ship
	 * can lose fuel during the window in a later build (a scoop failure, #8's
	 * damage model), and a plan priced three seconds ago would let it jump on
	 * fuel it no longer has. A refusal at this point cancels rather than
	 * half-jumping.
	 *
	 * ## What is rebuilt, and why the list is not shorter
	 *
	 * Everything the renderer holds that is keyed on *this* system. The
	 * `interiors` berth catalogue's own comment named this build ("a build that
	 * adds a jump owes it a clear"); the docking protocol's grants are per
	 * station and a grant at a station that is now light years away is a
	 * reservation nobody can honour; the caches are stamped with a clock and a
	 * body set that have both moved. `selectableCache`'s comment says it is a
	 * field rather than a `readonly` precisely because a system change would
	 * invalidate it, "which nothing does yet".
	 */
	private performJump(to: SystemRecord) {
		const decision = this.jumpDecision(to);
		if (!decision.ok) {
			this.jumpNotice = `jump aborted — ${decision.refusal}`;
			// Refused at the cut, in the dark, after the sweep has peaked.
			this.setWitchspace(abortWitchspace(this.witchspace));
			return;
		}
		jumpWorldTo(this.world, to);
		this.rebuildSystem();

		// What the plan left in the Hyperspace tank, §7's visited flag and a
		// first arrival's pending kind (#183 D4), in one event. The start
		// system is recorded at boot; this is every system after it. The adopt
		// point marks the save dirty here (#631); the flush below is #89's.
		this.adoptHoldings(
			applyHoldEvent(this.holdings(), this.commerceWorld, {
				kind: "arrival",
				galaxyIndex: to.galaxy,
				systemIndex: to.index,
				fuelLy: decision.plan.fuelLeftLy,
			}),
		);
		this.observeCurrentSystemRelay();

		// The flight session, reset to what arriving in a system is: at rest, in
		// normal flight, pointed at the new star, with nothing left of the leg
		// that ended in another system. The drive charge is deliberately **not**
		// refilled — §7 refills it on docking, and a jump is not a dock.
		this.clearFlightSession();
		this.clearSystemScopedState();
		// A jump is taken at the end of a step and `render` follows immediately.
		// Do the bounded system hand-off now: clear the departed routes and seed the
		// destination's parked ships without running full traffic projection here.
		this.ensureTrafficActors();
		this.updateLocalFrameBody();
		this.selectBootTarget();
		this.faceTheStar();
		this.refreshScannerContacts();
		// The exit (#195 D1, D2): after the ship is placed and faced, because the
		// rift stands behind it on its nose.
		this.beginArrival();
		this.setWitchspace(jumpedWitchspace());
		// The chart, if the Navigation tab is open. `jumpTo` is the chart's own
		// "the ship moved" entry point, so the course re-derives from the new
		// origin instead of the chart drawing a route from a system the ship has
		// left.
		this.chart?.handle.jumpTo(to.index);
		this.jumpNotice = `arrived at ${to.name}`;
		// D4's jump flush, **after the arrival is finished and not before it**.
		// It ran beside `visit`, above `clearFlightSession` and `faceTheStar`,
		// so the record carried the departure system's regime, throttle and
		// attitude beside the new arrival position — and the flush cleared the
		// dirty flag, so nothing below re-armed a write. A restore from that
		// record resumed at the new arrival point under the old throttle,
		// pointed away from the star. Same class as the dock flush this branch
		// already moved, and found the same way.
		this.saveDirty();
		this.saveFlush("jump");
	}

	/** The System relay is an arrival channel, never a map-opening side effect. */
	private observeCurrentSystemRelay(): void {
		const { record, contents } = this.world.system;
		this.commerceWorld = observeSystemRelay(
			this.commerceWorld,
			record.galaxy,
			contents.stations.map((station) => this.stationKey(station)),
			this.world.gameTime,
		);
		this.saveDirty();
	}

	/**
	 * Tear the old system's drawn objects down and build the new one's (#187).
	 *
	 * **The order is teardown, then build**, and it matters for one reason that
	 * is not obvious: `buildBodies` writes into the same three maps this clears,
	 * so building first would overwrite the handles the teardown needs to reach.
	 *
	 * `buildLights` is *not* called again — see its docstring. `buildEnvironment`
	 * is, because the bake is the star's own colour and this is a different
	 * star; it disposes what it replaces, which its own comment says it does
	 * "rather than assuming it is the first call". That day has arrived.
	 *
	 * What frees what is `gpu-teardown.ts`'s business, and the two failures it
	 * can have are `tests/gpu-teardown.test.ts`'s.
	 */
	private rebuildSystem() {
		// The last arrival's rift belongs to the system being left.
		this.clearArrivalRift();
		this.disposeFields();
		for (const mesh of this.meshes.values()) mesh.removeFromParent();
		for (const visual of this.bodyVisuals.values()) visual.dispose();
		for (const handle of this.interiorPresentations.values())
			handle.release.forEach((undo) => undo());
		this.interiorPresentations.clear();
		for (const station of this.stationVisuals.values()) station.dispose();
		this.meshes.clear();
		this.bodyVisuals.clear();
		this.stationVisuals.clear();
		this.layers.clear();
		// #208's schedule is keyed on body ids, and the next system's bodies get
		// the same ones (`planet-1`, `moon-2-1`). A queue entry that survived
		// would step the *new* body's bake at the wrong moment, and a stale
		// `bakeFacePx` would tell `setLayer` the new body already has the cube the
		// old one had. `visual.dispose()` above has already freed both cubes.
		this.bakeFacePx.clear();
		this.bakeQueue.length = 0;
		this.widestBodyId = undefined;
		this.starBody = undefined;

		// #201's per-station walk runs again inside `buildBodies`, so the record
		// of what it marked has to drop the system being left or it grows by a
		// station per jump — and a probe reading the last entry would be reading
		// a station that is no longer in the scene.
		for (let i = this.markedOcclusion.length - 1; i >= 0; i--)
			if (this.markedOcclusion[i][0].startsWith("station-"))
				this.markedOcclusion.splice(i, 1);

		this.buildBodies();
		this.buildFields();
		if (models.state("interiors") === "installed")
			void this.refreshInteriorMeshes().catch((error) =>
				this.warnInteriorFailure(error),
			);
		this.startModelQueue();
		this.buildEnvironment();
		// The sky is a picture of *this* system's neighbourhood, so a jump to a
		// different star draws a different sky (#431). The faint population is
		// not on this path at all — it is a function of the world seed, and the
		// point of splitting the two layers is that this line has nothing to do
		// with it.
		this.rebuildDerivedSky();
		// #207's programs for the new system's classes, now that its bodies exist.
		// The composer is long up on this path, so the target below is the one the
		// game renders into.
		this.prewarmReliefPrograms();
		void this.prewarmShipyardPrograms();

		// The scanner's buffer is one entry per body, filled in place every frame
		// so the projection allocates nothing. A system with more bodies than the
		// last would silently drop the surplus, and one with fewer would leave
		// stale contacts on the scanner.
		const bodies = this.world.system.bodies.length;
		while (this.scannerContactBuffer.length < bodies)
			this.scannerContactBuffer.push({} as ScannerContact);
		this.scannerContactBuffer.length = bodies;
	}

	/**
	 * Ask for cruise. It arrives `SPOOL_S` later, or not at all.
	 *
	 * Refused with no charge, because §7 meters cruise by the AU and a regime
	 * that engages on an empty tank would drop out on its first frame — the
	 * player would see a flicker rather than a refusal.
	 */
	engageCruise() {
		if (this.leg.regime === "cruise" || this.leg.spoolLeftS > 0) return;
		// One commitment at a time (#187). §8's window is a gamble the player has
		// taken; letting cruise start inside it would let them take it back.
		if (charging(this.jumpCharge)) {
			this.leg.lastExit = "jump charging";
			return;
		}
		if (this.chargeAu <= 0) {
			this.leg.lastExit = "no drive charge";
			return;
		}
		this.leg.detour = null;
		// **Cruise breaks the charge, it does not pause it.** A scan is attention
		// paid to a ship in front of the canopy; five seconds of it cannot include
		// a jump leg, and the nose is nowhere during one.
		this.leg.scanHold = beginScanHold();
		this.abortSystemSweep();
		const target = this.targetBody();
		const targetParentId = this.targetParentId();
		if (target && targetParentId) {
			const begun = beginCruiseGuidance({
				from: this.world.ship.pos,
				target,
				masses: this.masses(),
				targetParentId,
			});
			if (begun.error) {
				const id = begun.error.blockerId;
				this.leg.lastExit = `detour unavailable: ${this.bodyFor(id)?.name ?? id}`;
				return;
			}
			this.leg.detour = begun.guidance;
		}
		// A station with no detour is tracked directly; a detour tracks it on its
		// last leg already.
		this.leg.cruiseTrackId =
			target && targetParentId && !this.leg.detour ? target.id : null;
		this.leg.spoolLeftS = SPOOL_S;
		this.leg.lastExit = "";
	}

	/**
	 * Leave cruise, for whatever reason, and land in normal flight the way §1
	 * says: velocity along the nose, clamped to the assist cap.
	 *
	 * One method rather than a clamp at each exit site, because there are three
	 * of them — the auto-drop, the player's key and an empty tank — and the exit
	 * rule is the same for all three. A per-site clamp is how one of them ends up
	 * leaving the ship at 140 km/s.
	 *
	 * `matchBodyId` is what separates them. An arrival uses the selected body's
	 * frame; a proximity stop uses the blocker and stops at zero relative speed.
	 * A manual or charge exit passes no body and remains in the star frame.
	 */
	dropOut(
		reason: string,
		matchBodyId: string | null = null,
		stopInBodyFrame = false,
	) {
		if (this.leg.regime !== "cruise") {
			this.leg.spoolLeftS = 0;
			return;
		}
		// In the target's frame (`cruise.ts`'s `exitVelocity`): a station on a
		// 1 AU orbit moves at ~30 km/s, so an absolute clamp to the 2 km/s assist
		// cap would drop the player next to a target already leaving at fifteen
		// times the speed normal flight can manage.
		const frameVelocity = matchBodyId ? this.velocityOf(matchBodyId) : v3();
		this.world.ship.vel = stopInBodyFrame
			? frameVelocity
			: exitVelocity(this.nose(), this.leg.cruiseSpeedKms, frameVelocity);
		this.leg.proximityFrameBodyId = stopInBodyFrame ? matchBodyId : null;
		if (this.leg.proximityFrameBodyId)
			this.setLocalFrame(
				this.world.system.byId.get(this.leg.proximityFrameBodyId) ?? null,
			);
		this.leg.regime = "normal";
		// The other end of the leg — see the note beside the engage.
		markShipPlaced(this.world);
		this.saveDirty();
		this.leg.detour = null;
		this.leg.cruiseSpeedKms = 0;
		this.leg.cruiseTrackId = null;
		this.leg.throttle = 0;
		this.leg.lastExit = reason;
		if (this.leg.legStartedAtS !== null) {
			this.leg.lastLegS = this.world.gameTime - this.leg.legStartedAtS;
			this.leg.legStartedAtS = null;
		}
	}

	/**
	 * How long the rest of the approach takes at the current throttle, seconds —
	 * §5.1's headline readout. `null` when nothing is selected.
	 *
	 * See `cruise.ts`'s `legSeconds` for why the cruise case integrates instead
	 * of dividing.
	 */
	timeToTarget(): number | null {
		const target = this.targetBody();
		return target === null ? null : this.timeToBody(target);
	}

	/**
	 * One simulation step, in the order the game runs it.
	 *
	 * A method rather than statements inside `animate`, and `dt` an argument
	 * rather than something read from a clock in here — so a probe can cancel
	 * the frame loop and step the world itself with a fixed delta, running
	 * exactly what the game runs rather than its own copy of the order.
	 */
	step(dt: number) {
		if (this.photoMode || this.dead) return;
		// What the drive and thrusters do this step, set where they fly (#544).
		// Zero on every path that flies no vent: docked, and a placed attitude.
		// A cruise turn flies the attitude vents (`turnInCruise`, #647).
		this.driveShare = 0;
		this.lateralShare = 0;
		this.rotationShare = 0;
		// And the firing table and the cue, for the same reason: a step that
		// flies no vent fires none and saturates nothing, and a cue left up by
		// the last one runs out its hold on the clock.
		this.ventFiring = {};
		this.saturationCue = stepSaturationCue(
			this.saturationCue,
			{ linear: false, angular: false },
			this.world.gameTime,
		);
		this.updateTrafficAuthority();
		// Deadline changes are world-clock events, not side effects of drawing Requests.
		if (
			Object.values(this.requests.byId).some(
				(r) => r.status === "accepted" && r.terms.family === "salvage",
			)
		)
			this.adoptHoldings(
				applyHoldEvent(this.holdings(), this.commerceWorld, {
					kind: "requests-clock",
					at: this.world.gameTime,
				}),
			);
		// Before the phase branch, so a hold is retried while docked and ended in
		// every other phase (#314).
		this.stepHeldLaunch();
		// Before the phase branch as well, and for the opposite reason: docked
		// and on the rails are where the eject is *refused* (#660 D5), and a
		// refusal the branch below returned past would be a key doing nothing.
		this.stepEject(dt);
		this.stepHullAlarm(dt);
		this.comms.step(dt);
		if (this.dead) return;
		// Every phase, docked included: energy regenerates and shields recharge
		// on the sim clock wherever the ship is. The trigger is the pilot's
		// (`triggerHeld`), and what the gun delivered is this frame's shot.
		const armedGroup = this.armedFireGroup.current(this.fireGroups);
		const drilling = this.drillArmed();
		const powered = stepCondition(
			this.condition,
			dt,
			drilling ? this.drillTriggerHeld() : this.laserTriggerHeld(),
			drilling
				? DRILL_RATES
				: groupLaserRates(this.commander.loadout, armedGroup),
		);
		this.drill.powered = drilling && powered.fired;
		const gun = drilling ? { ...powered, fired: false, damage: 0 } : powered;
		if (gun.fired)
			this.leg.firedMuzzleIndices = groupMuzzleIndices(
				this.flownHull,
				armedGroup,
			);
		this.gunFiredNow = gun.fired;
		// The star heats the hull wherever the ship is, docked included (#931):
		// a station is far outside any band, so there it only cools. It reads
		// the frame-start position, as the gun reads the frame-start trigger.
		const starR = this.starDistanceR();
		this.condition = stepHullTemperature(gun.condition, dt, starR);
		// The fuel scoop, at the same distance (#932): in cruise inside the band
		// it fills the tank to the fitted capacity and the bank pays its draw.
		// The regime is the frame's start, as the distance is.
		const scoop = stepFuelScoop({
			rOverR: starR,
			cruising: this.leg.regime === "cruise",
			hull: this.commander.hull,
			loadout: this.commander.loadout,
			fuelLy: this.commander.fuelLy,
			energy: this.condition.energy,
			dt,
		});
		this.scooping = scoop.filling;
		if (scoop.filling) {
			this.condition = { ...this.condition, energy: scoop.energy };
			this.fuelLy = scoop.fuelLy;
		}
		if (!isAlive(this.condition)) {
			const star = this.world.system.bodies.find((b) => b.kind === "star");
			this.noticeDestroyed({
				kind: "heat",
				name: star?.name ?? this.world.system.record.name,
			});
		}
		const shot: PlayerShot = { fired: gun.fired, damage: gun.damage };
		// What the player sees and hears of the shot. Without these a held
		// trigger drew nothing and played nothing, and read as a dead key.
		const feedback = stepGunFeedback(this.leg.gunFeedback, gun.fired, dt);
		this.leg.gunFeedback = feedback.feedback;
		this.stepWeaponSound(dt, { fired: gun.fired, sound: feedback.sound });
		this.updateLocalFrameBody();
		// H6's lazy clear of the witness list, on the one clock that matters. This
		// line runs on every flight step including §12's docked and arriving
		// states, which come after it and return — so the clear happens whether or
		// not the pilot is flying, and it costs one array length on the frames
		// where there is nothing to clear.
		this.settleIncidentLists();
		this.stepDockingNoticeRange();
		// **§12's three states come first, and they return.** E5 suspends
		// flight: the throttle, the stick and the docking computer are all
		// inert, so none of the input handling below runs — and neither does
		// `stepDocking`, which is obligation 2's "nothing re-evaluates §3's
		// checks during it".
		//
		// **What still runs is named, not implied.** `stepDockPhase` advances
		// the clock, moves the bodies (`advanceWorldClock`) and ticks §6's
		// protocol — three things, and the rest of `step`'s flight tail does
		// not. That is enough for obligation 4 as §12.2 states it and enough for
		// every subsystem this game currently has on that tail; it is **not** a
		// standing equivalence, and an earlier version of this comment claimed
		// one. The protocol tick is here because the first build left it out and
		// a docked ship kept a grant that never expired. Anything per-frame
		// added below owes the same question, and the answer has to be written
		// rather than assumed — nothing checks it, because a test for "the
		// world keeps running" cannot tell a running world from three running
		// subsystems.
		if (!flightLive(this.dock.phase)) {
			// **Drop the pointer delta here too.** The flight tail below is what
			// normally consumes it, and this returns above that — so a mouse
			// moved while docked banked its delta for the whole session and
			// delivered it as a `MOUSE_MAX_STEP` kick on the first frame after
			// launch. Docked at the station console is exactly the case this
			// branch's reversal is about, and the comment there claimed the
			// delta was consumed. Sage found it.
			//
			// Photo composition is stepped by animate while simulation is held.
			this.dropPointer();
			// Same reason as the delta above: `stepScan` runs on the flight tail,
			// so this branch is a way off it. A charge banked before docking would
			// otherwise wait out the whole visit and complete on the first frame
			// back in the seat, with no attention paid in between.
			this.leg.scanHold = beginScanHold();
			this.abortSystemSweep();
			this.stepDockPhase(dt);
			return;
		}
		// Combat contacts integrate below, before the player flight step. Cruise
		// needs their position and velocity at the same frame-start instant as the
		// ship and world masses, including the frame on which spool-up completes.
		let contactTargetAtFrameStart: Mass | null = null;
		if (
			this.leg.regime === "cruise" ||
			(this.leg.spoolLeftS > 0 && this.leg.spoolLeftS <= dt)
		) {
			const target = this.targetBody();
			if (target && isDisplayContact(target)) {
				contactTargetAtFrameStart = {
					id: target.id,
					pos: { ...target.pos },
					radiusKm: target.radiusKm,
					vel: { ...target.velocity },
					accelerationBoundKms2: 0,
				};
			}
		}
		// The raider reads the player where the frame starts, as the ship and the
		// world masses are read, and may drop the player out of cruise before the
		// regime branch below chooses how to fly this frame.
		this.leg.struckFor = Math.max(0, this.leg.struckFor - dt);
		this.leg.scoop.left = Math.max(0, this.leg.scoop.left - dt);
		this.leg.charged.left = Math.max(0, this.leg.charged.left - dt);
		this.stepGunGimbal(dt);
		// The flown ships' poses before their own steps move them: the start of
		// each one's motion across this step (`collision.md` §4.1, node #664).
		this.fleetStarts = this.flownFleetPoses();
		// The solids every fight steers clear of (node #665), at the same clock.
		const solids = this.fightSolids();
		this.stepRaider(dt, shot, solids);
		this.stepRelay(shot, dt);
		this.stepTrafficEngagements(dt, shot, solids);
		this.stepMissileCombat(dt, solids);
		this.stepCargoCanisters(dt);
		this.stepDerelictScoops();
		this.stepDerelictFinding();
		this.stepShipmentClues();
		this.syncCargoContacts();
		// #48 deliberately couples no combat entity to the world yet: this is a
		// flyable balance rig over the shared flight loop, not production control.
		this.combatRig?.step(dt, this.held, this.leg.regime === "cruise", {
			ship: this.world.ship,
			nose: this.nose(),
			mouseFiring: this.mouseFiring,
			// The sightline through the reticle, not the ship's attitude: a player
			// looking off the nose aims where they are looking.
			aimOrigin: this.weaponOrigin(),
			aimNose: this.weaponAim(),
		});
		// The pad's sticks sit **beside** the key set rather than through it, so
		// the pad's contribution keeps its own magnitude (#283's F1). Nothing
		// clamps the sum here: `stepAngular` clamps the command to [-1, 1]
		// itself, and the keyboard's own 1.41x on a diagonal is left exactly as
		// it was.
		// **The chart's zeroing is back, and deleting it was a blocker.** It
		// exists so a stick orbiting the cluster does not also fly the ship or
		// cancel the docking computer. I removed it claiming the branch could
		// never be taken now that a console returns no axes — and that claim was
		// false: `readPadContext` answers `"instrument"` before it ever tests for
		// a console, the instrument *does* fly, and its d-pad ← is unclaimed so
		// it falls through to head-look. Pad-focus the instrument, turn to port,
		// open Galaxy Map, and the right stick orbited the cluster and yawed the
		// ship. Sage found it; the prose was the defect.
		const padAxes = padFlightAxes(this.padFrame, this.padContext());
		const levers =
			this.courierDeckActive && this.mfd!.lowered
				? this.mfd!.hands.input
				: null;
		const dragged = levers ? this.mfd!.hands.takeThrottle() : null;
		const trim = padAxes.throttleTrim + (levers?.trim ?? 0);
		const stickToChart = this.chartHasStick();
		const padYaw = stickToChart ? 0 : padAxes.yaw;
		const padPitch = stickToChart ? 0 : padAxes.pitch;
		// #532: from the cut until the sky is back the pilot's hands are held, on
		// the principal's ruling. The clock runs and the ship flies on; nothing is
		// near the arrival point, and the wind-up before the cut is never held.
		// #535: the opening flies the ship, so the pilot's hands are off it for
		// the whole sequence — the same hold, for a different reason.
		const handsHeld =
			witchspaceControlHeld(this.witchspace) || this.openingActive;
		// Normal flight keeps mouse steering in either view; Photo owns the
		// pointer in animate and holds this simulation step.
		const yaw = handsHeld
			? 0
			: this.axis("fly.yawStarboard", "fly.yawPort") +
				padYaw +
				(levers?.yaw ?? 0);
		const pitch = handsHeld
			? 0
			: this.axis("fly.pitchUp", "fly.pitchDown") +
				padPitch +
				(levers?.pitch ?? 0);
		const roll = handsHeld
			? 0
			: this.axis("fly.rollStarboard", "fly.rollPort") +
				padAxes.roll +
				(levers?.roll ?? 0);
		if (this.courierDeckActive)
			this.mfd!.dashboard.drive(this.leg.throttle, pitch, yaw, roll, dt);

		// §7: any control input cancels the computer. Read before the rates are
		// stepped, so the cancel and the input land on the same frame rather than
		// the computer getting one more frame of authority over a player who has
		// already taken the stick.
		//
		// **The throttle counts.** It was left out of the first version, and the
		// result was worse than no cancel: `stepDockingComputer` overwrites
		// `this.throttle` on the same frame, so a player pushing the throttle got
		// neither a cancel nor an effect — an input that visibly does nothing.
		// §8's wind-up. It only *arms* a jump — the frame it fires on is flown
		// like any other so damage and a failed entry can still cancel it
		// (`takePendingJump`), and the jump is taken at the end of the step,
		// after which nothing of this frame means anything in the new system.
		//
		// **Before the docking-computer branch, because that branch returns.**
		// It sat after it until sage round 4 (codex): a player who charged a
		// jump with the autopilot engaged got frames that flew and docked but
		// never decremented the charge, so the jump stayed armed until docking
		// cancelled it. The autopilot path calls `advanceNormalFlight` like any
		// other, so it takes an armed jump — it simply never armed one.
		if (charging(this.jumpCharge)) this.stepJumpCharge(dt);

		if (
			this.dockingComputer.engaged &&
			this.hasControlInput(yaw, pitch, roll, dragged)
		) {
			this.cancelComputerApproach();
		}
		if (
			(this.leg.detour || this.leg.cruiseTrackId) &&
			this.hasControlInput(yaw, pitch, roll, dragged)
		) {
			this.leg.detour = null;
			this.leg.cruiseTrackId = null;
			// A throttle key is the player's chosen value for this same frame.
			// Do not briefly promote throttle-down to full cruise before its normal
			// input handling below can apply it.
			//
			// **The trigger is a throttle input too**, and leaving it out of this
			// guard made braking *accelerate*: the trim counts as control input,
			// so a left-trigger pull cancelled the detour and then fell through to
			// full cruise — 98.3% throttle where the same act on `control` leaves
			// 18.3%. Sage found it, round 4, and it is exactly the failure the
			// keyboard half of this guard was written for.
			if (
				!this.held("fly.throttleUp") &&
				!this.held("fly.throttleDown") &&
				trim === 0 &&
				dragged === null
			)
				this.leg.throttle = 1;
		}

		// One range scan and one orbital evaluation per station for the whole
		// step: the autopilot reads the same approach the crossing test then uses
		// as its "before" half, and neither moves the ship, so a second
		// evaluation would be the same answer at the same clock value.
		const approaches = this.dockingApproaches();
		const throttleRate = [...approaches.values()].some(
			({ pose }) => length(pose.rel) <= TRAFFIC_STATION_EXCLUSION_KM,
		)
			? STATION_THROTTLE_RATE_SCALE
			: 1;

		const computer = this.stepDockingComputer(dt, approaches);
		if (computer) {
			// The computer has the stick; `F`'s turn does not resume after it.
			this.leg.faceTurnId = null;
			this.dropPointer();
			if (FLIGHT_SOUND.arms === "legacy") this.audio.ambient(this.leg.throttle);
			// The computer flies the lever, as it did before the strafe keys:
			// a key held while it flies has already cancelled it above.
			this.advanceNormalFlight(
				dt,
				approaches,
				computer,
				speedDemand(this.leg.throttle),
			);
			return;
		}
		this.computerFollower.reset();

		// The mouse, when it has been captured, and the keyboard always — the
		// principal's choice of "both, mouse on by default". A pointer delta is a
		// *nudge* rather than a stick position, so it enters as an impulse on the
		// rate and is then damped like everything else; the keys are the stick.
		//
		// **A panel suspends it, exactly as it suspends the sticks.** A player
		// reading a console with the pointer captured had the same ship flying
		// off underneath them. The accumulated delta is **consumed** rather than
		// held, so closing the panel does not deliver a turn built up while it
		// was open.
		//
		// **The keyboard is deliberately not in this, and that is now a ruling
		// rather than an omission.** `this.axis(...)` a few lines below is
		// unconditional, and the principal confirmed it should stay so when the
		// question was put to them. The difference is real: a key has to be
		// *held*, so a keyboard player reading a console is not flying unless
		// they are still pressing something, while a stick drifts and a pointer
		// nudges without sustained intent. An earlier version of this comment
		// said the reason "was never about the device", which overreached in the
		// other direction; sage caught that.
		const flying = !handsHeld && contextFliesShip(this.padContext());
		const { dx, dy } = this.takePointer();
		if (!flying) this.flickMeter.reset();
		// The settings row's turn per pixel (node #640), read each frame so a
		// change on the screen flies on the next one.
		const sensitivity = this.settings.value.mouseSensitivity;
		const impulse = flying
			? pointerImpulse(dx, dy, sensitivity)
			: { pitch: 0, yaw: 0, roll: 0 };

		// Rotation carries momentum (`stepAngular`, inside the Hull step): the
		// ship eases into a turn and, with the assist on, eases out of it.
		// Setting the rate straight from the key state is what made this feel
		// like 1984. With the assist off it is §3.9's uncapped law, flown under
		// `?rotation=newtonian` (#618) and the only law since the vents (#619).
		// What the pilot's hands hold, or nothing while they are held off the
		// ship (#532, #535).
		const pilotHeld = (id: CommandId) => !handsHeld && this.held(id);
		// A vent slot's command fires that vent alone, on top of what the axes
		// ask (#620, §3.5): it turns the hull and pushes it at once. Flown below,
		// in one Hull step with the translation (#646): nothing between here and
		// there reads the attitude or the rates.
		const direct = heldVents(pilotHeld);
		// `F`'s turn flies the stick until the pilot takes it, with the assist
		// on whatever the toggle says, as the docking computer flies it.
		const faceStick = this.stepFaceTurn(
			dt,
			handsHeld ||
				yaw !== 0 ||
				pitch !== 0 ||
				roll !== 0 ||
				impulse.pitch !== 0 ||
				impulse.yaw !== 0 ||
				Object.keys(direct).length > 0,
		);
		const turnShare = this.fineFrame() !== null ? FINE_STICK : 1;
		const fineTurn = (a: Angular): Angular => ({
			pitch: a.pitch * turnShare,
			yaw: a.yaw * turnShare,
			roll: a.roll * turnShare,
		});
		const hands = {
			stick: fineTurn(faceStick ?? { pitch, yaw, roll }),
			impulse: fineTurn(impulse),

			turnAssist: faceStick ? true : this.assist,
			direct,
		};
		// #641's readout of what a flick delivered, off the step that flew it:
		// the pointer, the impulse, what the couple could not pay and the
		// assist, none of which the lever or the spool below changes.
		const meterFlick = (flown: HullStep) => {
			if (!flying) return;
			const unpaid = flown.impulseUnpaid;
			this.flickMeter.frame(
				dx,
				dy,
				dt,
				{ pitch: impulse.pitch - unpaid.pitch, yaw: impulse.yaw - unpaid.yaw },
				this.assist,
				sensitivity,
			);
		};

		// Held rather than stepped, for the same reason throttle is: an angle the
		// player is choosing by eye wants a rate, not a ladder of fixed stops.
		if (this.view === "chase") this.stepKeyOrbit(dt);

		// **The lever moves only with the assist on** (#620, `flight-model.md`
		// §3.6). Off, the same keys and triggers fire the main drive and the
		// retro vents while held (`pilotDemand`), and the lever keeps the speed
		// the assist will hold when it is switched back on.
		const lever =
			!handsHeld && leverMoves(this.assist, this.leg.regime === "cruise");
		if (lever && this.held("fly.throttleUp"))
			this.leg.throttle = Math.min(1, this.leg.throttle + dt * throttleRate);
		if (lever && this.held("fly.throttleDown"))
			this.leg.throttle = Math.max(0, this.leg.throttle - dt * throttleRate);
		// The triggers **trim** the throttle rather than setting it (#283's F2).
		// A pull is a speed, not a position: let go and the throttle stays where
		// it was, which is what a throttle is — and it keeps `throttleRate`,
		// which is scaled down near a station so docking stays flyable, and
		// keeps every existing writer of `this.throttle` from being fought on
		// the next frame. `pad-bindings.ts` argues the rejected arm.
		if (lever && dragged !== null) this.leg.throttle = dragged;
		else if (lever && padAxes.throttleTrim !== 0)
			this.leg.throttle = Math.min(
				1,
				Math.max(
					0,
					this.leg.throttle + padAxes.throttleTrim * dt * throttleRate,
				),
			);
		if (FLIGHT_SOUND.arms === "legacy") this.audio.ambient(this.leg.throttle);

		// The spool-up runs in whichever regime the ship is in, and hands over at
		// zero. Cruise begins at full throttle, because a wind-up that ends with
		// the ship still stationary is a wind-up the player has to follow with a
		// second input for no reason.
		if (this.leg.spoolLeftS > 0) {
			this.leg.spoolLeftS = Math.max(0, this.leg.spoolLeftS - dt);
			if (this.leg.spoolLeftS === 0) {
				this.leg.regime = "cruise";
				// **A leg's two ends are transitions, and its middle is not.** Position
				// and attitude are saved state (`CommanderRecord.flight`) and vary every
				// frame, so they ride on whatever else writes — but a within-system
				// cruise leg with no market event would write nothing at all, including
				// at quit, which is the leg-loss D4 rejected. The engage and the exit
				// are the two moments worth a write.
				this.saveDirty();
				this.leg.proximityFrameBodyId = null;
				this.leg.throttle = 1;
				this.leg.legStartedAtS = this.world.gameTime;
				// The leg's draw: whether a raider comes, and when.
				this.scheduleLegEncounter();
			}
		}

		if (this.leg.regime === "cruise") {
			// The player's leg is cruise's, but the raider and the engaged
			// carriers fly on in normal flight and meet what they fly into
			// (`collision.md` §3, §6; node #664): the same passes `stepWorld`
			// runs, without the player, from the world as it stands before the
			// leg moves the clock.
			const fleet = this.fleetOf(dt, { player: false });
			const fromTime = this.world.gameTime;
			const starts =
				fleet.length > 0
					? worldStarts(this.world.system, fromTime, this.derelictSolids(dt))
					: null;
			meterFlick(this.turnInCruise(dt, hands));
			this.stepCruise(dt, contactTargetAtFrameStart);
			if (starts)
				this.landFleet(
					stepFleet(this.world, fleet, starts, { fromTime, dt }),
					fleet,
				);
			return;
		}

		const fine = this.syncFineThrottle();
		const asked = pilotDemand(
			pilotHands(pilotHeld, {
				assist: this.assist,
				throttle: this.leg.throttle,
				padTrim: handsHeld ? 0 : trim,
				padHeave: handsHeld ? 0 : padAxes.heave,
			}),
		);
		const flown = this.advanceNormalFlight(
			dt,
			approaches,
			hands,
			fine ? fineDemand(asked) : asked,
		);
		meterFlick(flown);
	}

	/**
	 * The normal-flight tail of a step: the world, the tank, the docking test.
	 *
	 * One method rather than two copies, because the autopilot branch above ends
	 * the same way. Two copies is how a later post-step hook lands in one of
	 * them and the computer silently stops obeying a rule hand flying does.
	 */
	private advanceNormalFlight(
		dt: number,
		before: Map<string, DockingApproach>,
		hands: HullHands,
		demand: LinearDemand,
	): HullStep {
		const previous = {
			shipPos: { ...this.world.ship.pos },
			gameTime: this.world.gameTime,
		};
		// `before` is the approaches from the top of the step, for every station
		// close enough to be flown into: a plane crossing is a property of the
		// pair of frames, and the "before" half stops existing the moment the
		// ship moves.

		const fleet = this.fleetOf(dt);
		// The whole world, not just the ship: `dt` is sim seconds and the bodies
		// are on orbits driven by the same clock. Stepping the ship alone would
		// freeze the system around it, which is the state the scaffold was in.
		// One Hull step (#646): the hands' stick turns the hull, and the
		// translation vents move it along the nose it has just turned to. The
		// turn's push is in this step's velocity, inside the step.
		const flown = stepWorld(
			this.world,
			{ nose: this.nose(), up: this.shipUp(), rates: this.leg.rates },
			{ ...hands, translation: this.translation(dt, demand) },
			dt,
			this.flownPerformance,
			// `collision.md` §5: solid exactly when the phase is not exempt.
			// This tail only runs while flying, so the gate is the predicate
			// read rather than a second statement of which phase that is.
			collisionExempt(this.dock.phase) ? null : this.flownSolid,
			// §4.2: every plane in reach, from the top of the step. The step
			// weighs the crossing against its impacts and hands back the one
			// that owned the tick.
			this.planesOf(before),
			// C4b, §6 (node #664): every other ship this step can meet.
			fleet,
			this.derelictSolids(dt),
		);
		this.advanceShipmentClock();
		// §3: every surface met lands through the one damage path, so a hull at
		// zero dies the way a kill by fire does.
		for (const impact of flown.impacts) {
			const body = this.world.system.byId.get(impact.bodyId);
			const wreck = body
				? undefined
				: this.wreckReadings().find((w) => w.key === impact.bodyId);
			const contact = wreck
				? wreckContact({ ...wreck, identified: true })
				: null;
			const name = body?.name ?? contact?.name ?? "a ship";
			this.collisionImpacts++;
			this.lastCollisionImpact = {
				bodyId: impact.bodyId,
				closingKms: impact.closingKms,
				damage: impact.damage,
				resting: impact.resting,
			};
			this.takeDamage(impact.damage, impact.side, `struck ${name}`, {
				kind: body ? "body-collision" : "ship-collision",
				name,
			});
		}
		if (flown.ghosts.length > 0) {
			this.collisionGhostSteps++;
			this.lastCollisionGhost = flown.ghosts[flown.ghosts.length - 1];
		}
		// C4b: another ship met, through the same damage path.
		for (const impact of flown.shipImpacts) {
			this.collisionImpacts++;
			this.lastCollisionImpact = {
				bodyId: impact.with,
				closingKms: impact.closingKms,
				damage: impact.damage,
				resting: impact.resting,
			};
			this.takeDamage(
				impact.damage,
				impact.side,
				`struck ${this.fleetName(impact.with)}`,
				{ kind: "ship-collision", name: this.fleetName(impact.with) },
			);
		}
		this.landFleet(flown.fleet, fleet);
		// The attitude step's rates and the translation firing's kick (#619).
		this.applyHullTurn(flown);
		// Off the vents that fired (#544, `flight-model.md` §4): the sound
		// hears what the firing table says, not a figure beside it. One table,
		// so one read: the translation half fires translation vents only
		// (`tests/hull-step.test.ts`), so every attitude vent's level — a
		// directly fired one included — is the attitude half's, as the old
		// read off that half alone gave.
		const shares = thrustShares(flown.firing, this.flownPerformance);
		this.driveShare = shares.main;
		this.lateralShare = shares.lateral;
		this.rotationShare = shares.rotation;
		// §3.8.1: the same table the plumes draw, and the cue off the sim's
		// own flags — nothing here decides what saturated means.
		this.ventFiring = flown.firing;
		this.saturationCue = stepSaturationCue(
			this.saturationCue,
			flown.saturated,
			this.world.gameTime,
		);
		// After the world moved, because the hold is measured against where the
		// target *is* this frame: a carrier that drove out of range mid-charge
		// breaks it, and reading the old position would hold it forever.
		this.stepScan(dt);
		this.stepSurvey(dt);
		this.stepExtraction(dt);
		this.stepDrill(dt);
		this.stepSystemSweep();
		this.stepFieldDiscovery(previous);
		// §7: the tank refills passively in normal flight, and that is the
		// anti-stranding rule rather than a convenience.
		this.chargeAu = chargeAfterRegen(this.chargeAu, dt, this.chargeCapacityAu);
		this.stepDocking(flown.plane);
		// Last, because §8's wind-up is only vulnerable if the frame it fires on
		// is flown first — `stepDocking` is what applies a failed entry's damage,
		// and damage cancels the charge.
		this.takePendingJump();
		return flown;
	}

	/** Where each flown fleet ship stood before this step moved it. */
	private fleetStarts = new Map<string, FleetPose>();

	/**
	 * Where the last step's sweep left each collidable projected carrier, at
	 * the clock it ended on (`presentedTrafficStep`'s `from`, node #664).
	 */
	private readonly trafficSweptEnds = new Map<CarrierKey, TrafficSweptEnd>();

	/**
	 * The ships this frame flies other than the player (node #664): the
	 * raider in its duel — a relay's defender is one — and every engaged
	 * carrier, keyed by their carrier keys.
	 */
	private flownFleetPoses(): Map<string, FleetPose> {
		const poses = new Map<string, FleetPose>();
		const flight = this.duelRaider()?.flight;
		if (flight && this.leg.encounter)
			poses.set(this.leg.encounter.slot.key, poseOfFlight(flight));
		for (const [key, engagement] of this.trafficEngagements)
			poses.set(key, poseOfFlight(engagement.flight));
		return poses;
	}

	/** The raider flown in a duel now, or `null`. */
	private duelRaider() {
		return this.leg.encounter?.phase === "duel"
			? this.leg.encounter.raider
			: null;
	}

	/**
	 * The solids beside every fight this frame (node #665), from the one
	 * builder: around the pilot, the duel's raider and each engaged carrier,
	 * since a carrier can be flown far from the pilot
	 * (`TRAFFIC_DEMATERIALIZE_KM`). Read before any of them is stepped, at the
	 * clock their own steps start from.
	 *
	 * Those are every ship a controller flies here. A relay's defender is
	 * `this.encounter` — `callDefender` writes it there — so it is the duel's
	 * raider and flies through `stepRaider` with this list. The relay's
	 * tender flies none: it is placed by `tenderOffset`, a scripted path.
	 */
	private fightSolids(): AvoidSphere[] {
		// No encounter in any phase and no engagement: nothing will read it. Any
		// phase, not the duel alone, because a raider enters the duel inside the
		// step that flies its first frame.
		if (!this.leg.encounter && this.trafficEngagements.size === 0) return [];
		const near: Vec3[] = [this.world.ship.pos];
		const raider = this.duelRaider();
		if (raider) near.push(raider.flight.ship.pos);
		for (const engagement of this.trafficEngagements.values())
			near.push(engagement.flight.ship.pos);
		return avoidanceSolids(this.world.system, this.world.gameTime, near);
	}

	/**
	 * Every ship other than the player that this frame's step can meet
	 * (`collision.md` §2.4, §5, §6; node #664): `stepWorld`'s in normal
	 * flight, and `stepFleet`'s while the player cruises — `options.player`
	 * false, so the player's leg poses no carrier, as it meets none.
	 *
	 * The **flown** ones — the raider and the engaged carriers — from where
	 * they stood before their own steps to where those left them. A carrier on
	 * its **projection** is met only while its route phase collides (§5): from
	 * where it is drawn at the step's start to where it is drawn at its end
	 * (`presentedTrafficStep`), at the velocity that displacement is, and only
	 * near enough to be reached this step by the player or by any flown ship
	 * (`projectedMayMeet`) — a raider or an engaged carrier meets a projected
	 * one the player is nowhere near. It is `projected`, so the step does not
	 * sweep it against the world — a route cannot be bounced — until a meeting
	 * hands it to flight (`landFleet`): from then the step sweeps it as it does
	 * a flown ship, from where it stood to where the meeting left it.
	 */
	private fleetOf(
		dt: number,
		options: { player: boolean } = { player: true },
	): FleetShip[] {
		const ships: FleetShip[] = [];
		const flown = (id: string, hull: HullId, end: FleetPose) => {
			const start = this.fleetStarts.get(id) ?? {
				...end,
				pos: sub(end.pos, scale(end.vel, dt)),
			};
			ships.push({
				id,
				projected: false,
				motion: {
					massT: HULL_SPECS[hull].massT,
					primitives: this.hullSolidOf(hull),
					start: shipPose(start.pos, start.nose, start.up),
					end: shipPose(end.pos, end.nose, end.up),
					velStart: start.vel,
					velEnd: end.vel,
				},
			});
		};
		const raider = this.duelRaider();
		if (raider && this.leg.encounter)
			flown(
				this.leg.encounter.slot.key,
				RAIDER_HULL_ID,
				poseOfFlight(raider.flight),
			);
		for (const [key, engagement] of this.trafficEngagements)
			flown(key, engagement.hullId, poseOfFlight(engagement.flight));
		const player = this.world.ship;
		// Everything flown this step is what a projection can be met by: the
		// player, on the velocity it starts the step with — unless it is not
		// in the step's pairs, as in cruise, where its leg would reach every
		// carrier along it — and each flown fleet ship along its own step.
		const movers = [
			...(options.player
				? [{ start: player.pos, end: add(player.pos, scale(player.vel, dt)) }]
				: []),
			...ships.map((ship) => ({
				start: ship.motion.start.origin,
				end: ship.motion.end.origin,
			})),
		];
		// Only this step's collidable carriers carry an end into the next.
		const sweptBefore = new Map(this.trafficSweptEnds);
		this.trafficSweptEnds.clear();
		// The materialised contacts: a carrier not drawn near the player is
		// not posed for a meeting at all.
		for (const key of this.trafficContacts.keys()) {
			if (this.trafficEngagements.has(key)) continue;
			const route = this.trafficRouteByKey(key);
			const actor = this.trafficActorByKey(key);
			if (!route || !actor || !route.nose || !route.up) continue;
			if (route.present === false || !trafficCollides(route.phase)) continue;
			// Where it is drawn at both ends of the step, each at its own clock,
			// by the law the render path draws it with — never `contact.pos`
			// plus `contact.velocity · dt`: the drawn step carries the 10 Hz
			// correction as well, and a projection's `vel` read 0.082 km/s on a
			// step that moved kilometres (the corpus row's finding). A phase
			// that collides is never settled in a berth (§5 exempts all three),
			// so no parked resample is owed here.
			// Started where the last sweep ended, so the jump an authority tick
			// draws between two frames is swept too (`presentedTrafficStep`);
			// recorded before the reach cut, so a step not posed still carries.
			const drawn = presentedTrafficStep(
				{
					current: route,
					currentAtS: this.trafficProjectionAtS,
					prior: this.trafficPreviousRoutes.get(key) ?? null,
					priorAtS: this.trafficPreviousProjectionAtS,
				},
				this.world.gameTime,
				dt,
				sweptBefore.get(key) ?? null,
			);
			this.trafficSweptEnds.set(key, {
				atS: this.world.gameTime + dt,
				pos: drawn.end,
				attitude: drawn.endAttitude,
			});
			// Reachable this step by anything flown at all, taken early so a
			// system's Traffic is not posed every frame for nothing.
			if (
				!projectedMayMeet(
					{ pos: drawn.start, vel: drawn.vel },
					movers,
					dt,
					FLEET_REACH_KM,
				)
			)
				continue;
			const turned =
				drawn.startAttitude && drawn.endAttitude
					? { start: drawn.startAttitude, end: drawn.endAttitude }
					: null;
			if (!turned) continue;
			ships.push({
				id: key,
				projected: true,
				motion: {
					massT: HULL_SPECS[actor.hullId].massT,
					primitives: this.hullSolidOf(actor.hullId),
					// Turned at each end as it is drawn there, so the box sweeps
					// the turn the hull is seen to make.
					start: shipPose(drawn.start, turned.start.nose, turned.start.up),
					end: shipPose(drawn.end, turned.end.nose, turned.end.up),
					velStart: drawn.vel,
					velEnd: drawn.vel,
				},
			});
		}
		return ships;
	}

	/** A hull's collision box (P1), cached per hull. */
	private readonly hullSolids = new Map<HullId, readonly Primitive[]>();
	private hullSolidOf(hull: HullId): readonly Primitive[] {
		let solid = this.hullSolids.get(hull);
		if (!solid) {
			const spec = HULL_SPECS[hull];
			solid = [hullBox(spec.env, spec.envCentre)];
			this.hullSolids.set(hull, solid);
		}
		return solid;
	}

	/** What a meeting names a ship by, for the reason a damage carries. */
	private fleetName(id: string): string {
		if (this.leg.encounter?.slot.key === id) return this.leg.encounter.name;
		const actor = this.trafficActorByKey(id as CarrierKey);
		return actor?.callsign ?? "a ship";
	}

	/**
	 * Land what the step did to every fleet ship (node #664): where it ended,
	 * and every meeting through the one damage path a ship has.
	 *
	 * - **The raider** takes its damage on its own condition. A hull at zero is
	 *   destroyed in this tick (`landRaiderImpacts`), through the end a kill
	 *   by fire takes (§3) — not on a later duel step, which a ram that kills
	 *   the pilot too would never reach.
	 * - **A carrier** — flown already, or handed to flight now at the pose the
	 *   bounce left it in (§6: a projected pose cannot express a bounce) —
	 *   takes it on its engagement's condition, and the world hears H3d's
	 *   answer: a kill, a divert, or nothing for shields alone. **No heat**:
	 *   an impact is not yet an offence (#675 builds that). The pilot's own
	 *   hull meeting it is cause, as their fire is (`provoke`); another ship's
	 *   is not.
	 */
	private landFleet(steps: readonly FleetStep[], fleet: readonly FleetShip[]) {
		steps.forEach((step, index) => {
			const ship = fleet[index];
			const encounter = this.leg.encounter;
			if (encounter?.slot.key === step.id) {
				// A raider a collision finishes is destroyed in this tick, through
				// the end a kill by fire takes (§3) — named for what it met. The
				// player's own ram pays as the gun does; a raider that flew into
				// a station alone pays nobody.
				const landed = landRaiderImpacts(
					encounter,
					step,
					this.leg.encounterView,
				);
				if (!landed) return;
				if (landed.wreck)
					this.endEncounter(
						encounter,
						landed.encounter,
						landed.wreck,
						impactCauseOf(step.impacts, PLAYER_SHIP_ID),
					);
				else {
					this.leg.encounter = landed.encounter;
					// `stepRaider` drew the view before the step moved the raider;
					// the hull and the scanner show where the step left it.
					this.leg.encounterView = landed.contact;
				}
				return;
			}
			if (ship.projected && step.impacts.length === 0) return;
			const key = step.id as CarrierKey;
			const actor = this.trafficActorByKey(key);
			if (!actor) return;
			const engaged = this.trafficEngagements.get(key);
			// The pilot's own hull meeting an engaged carrier is cause, as their
			// fire landing is (`provoke`).
			const flying = engaged
				? step.impacts.some((i) => i.with === PLAYER_SHIP_ID)
					? provoke(engaged)
					: engaged
				: this.engageByImpact(actor, ship, step);
			if (!flying) return;
			const before = flying.condition;
			let after = before;
			for (const impact of step.impacts)
				after = applyDamage(after, impact.damage, impact.side);
			const engagement: Engagement = {
				...flying,
				flight: { ...flying.flight, ship: { pos: step.pos, vel: step.vel } },
				condition: after,
			};
			this.trafficEngagements.set(key, engagement);
			if (step.impacts.length === 0) return;
			const from = this.carrierCondition(key).condition;
			const outcome = impactOutcome(before, after, from);
			const cause = impactCauseOf(step.impacts, PLAYER_SHIP_ID);
			if (outcome === "kill") {
				this.impactKillTrafficCarrier(actor, engagement, cause);
				return;
			}
			for (const event of trafficImpactTransitions(
				systemIndexOfKey(key),
				actor,
				outcome,
				from,
				this.world.gameTime,
				cause,
			))
				this.applyCarrierTransition(key, event, actor.hullId);
			if (outcome === "divert" && !this.dead)
				this.leg.lastExit = `${actor.callsign} disabled in a collision — running home`;
		});
	}

	/**
	 * A projected carrier a meeting hands to flight (§6), at the pose the
	 * bounce left it in — as a shot hands one over (`engageStruckTraffic`),
	 * with the same seed and the same assault clock, so a fight that follows
	 * is the same incident. Its H3 intent is toward the pilot, so an armed
	 * hull closes only when the pilot was a party to the meeting; one met by
	 * another ship or by the world runs, until the pilot gives it cause
	 * (`provoke`).
	 */
	private engageByImpact(
		actor: TrafficActor,
		ship: FleetShip,
		step: FleetStep,
	): Engagement | null {
		if (!this.trafficOperational(actor.key)) return null;
		const engagement = engage(
			{
				key: actor.key,
				hullId: actor.hullId,
				pos: step.pos,
				vel: step.vel,
				nose: ship.motion.end.z,
				up: ship.motion.end.y,
				voyageOrdinal: this.trafficVoyage(actor),
				loadout: this.npcFitFor(actor.hullId, actor.key),
			},
			carrierInstanceSeed(
				this.trafficHomeRecord({ key: actor.key }).seed,
				actor.key,
				this.carrierCondition(actor.key).instanceOrdinal,
				DOMAIN.TRAFFIC_ENGAGEMENT,
			),
			{
				assaultAlreadyCharged: assaultCharged(this.legalStatus(), actor.key),
				// Cause only when the pilot was a party to the meeting — any of
				// them, not the worst: a raider's ram does not turn a patrol on
				// a pilot who was nowhere in it.
				byPilot: step.impacts.some((i) => i.with === PLAYER_SHIP_ID),
			},
		);
		this.trafficEngagements.set(actor.key, engagement);
		return engagement;
	}

	/** The planes a step watches (`collision.md` §4.2): every approach in
	 *  reach but the station the session names. */
	private planesOf(before: Map<string, DockingApproach>): PlaneWatch[] {
		return [...before]
			.filter(([id]) => id !== this.dock.stationId)
			.map(([stationId, { frame, pose }]) => ({
				stationId,
				frame,
				before: pose,
			}));
	}

	/**
	 * **Probe affordance, not an input path.** No game flow calls this seam.
	 * The crossing a ship placed on both sides of a plane makes, for a probe
	 * that puts it there rather than flying it: `before` is
	 * `dockingApproaches` taken on the outer side, and the ship is where it
	 * stands now. The search `stepWorld` makes, without the sweep — a
	 * placement is not motion — so `stepDocking` of the result reaches the six
	 * checks the way a flown crossing does.
	 */
	crossingFrom(before: Map<string, DockingApproach>): WorldPlane | null {
		return crossedPlane(
			this.world,
			this.planesOf(before),
			{ nose: this.nose(), up: this.shipUp() },
			1,
		);
	}

	/**
	 * Every station near enough to cross a plane this frame: its aperture frame
	 * and the ship's pose in it, computed **once**.
	 *
	 * The frame rides along with the pose because both halves cost the same
	 * orbital evaluation — `stationPose` and `bodyVelocity` each walk the
	 * contents to resolve a parent — and the crossing test needs both. An
	 * earlier version returned poses alone and `stepDocking` then rebuilt the
	 * frame per station, doubling that work every frame for nothing.
	 *
	 * Bounded by `VICINITY_KM` rather than run over the whole system: a station
	 * an AU away cannot be crossed by any step the clamp allows. The walk is in
	 * range order, which is what lets it stop at the first station out of range
	 * — and what makes the nearest crossing the one resolved.
	 */
	private dockingApproaches(): Map<string, DockingApproach> {
		const approaches = new Map<string, DockingApproach>();
		for (const { id, km } of this.stationsByRange()) {
			if (km > VICINITY_KM) break;
			approaches.set(id, {
				frame: this.apertureFrameOf(id),
				pose: this.entryPoseOf(id),
			});
		}
		return approaches;
	}

	/**
	 * One frame of cruise.
	 *
	 * Ship, target and mass snapshots are all taken at the frame-start clock.
	 * `advanceCruise` evaluates their relative motion at the same sub-step times;
	 * the world clock moves exactly once after it returns. The ship is *placed*
	 * rather than integrated: §1 nose-locks velocity, so there is no momentum
	 * here to carry across frames.
	 *
	 * `ship.vel` is still written, because the HUD and everything downstream read
	 * it — but it is a **report** of this frame's motion, not a state the next
	 * frame integrates. That is the difference between the two regimes stated in
	 * one line of code.
	 */
	private stepCruise(dt: number, contactTargetAtFrameStart: Mass | null) {
		if (!this.stepDetour(dt)) return;
		const previous = {
			shipPos: { ...this.world.ship.pos },
			gameTime: this.world.gameTime,
		};
		const nose = this.nose();
		const target = this.targetBody();
		const targetMotion = target
			? isDisplayContact(target) && contactTargetAtFrameStart?.id === target.id
				? contactTargetAtFrameStart
				: {
						pos: { ...target.pos },
						radiusKm: target.radiusKm,
						vel: this.targetVelocity(),
						accelerationBoundKms2: isDisplayContact(target)
							? 0
							: bodyAccelerationBound(this.world.system, target.id),
					}
			: null;
		const step = advanceCruise({
			pos: this.world.ship.pos,
			nose,
			throttle: this.leg.throttle,
			dt,
			masses: this.masses(),
			target: targetMotion,
			params: this.cruiseParams,
			chargeAu: this.chargeAu,
			targetParentId: this.targetParentId(),
		});
		// One explicit frame timeline: cruise consumes snapshots at `t`, then the
		// world moves once to `t + dt`. The pure step already carried a proximity
		// stop with its blocker through the unconsumed interval.
		advanceWorldClock(this.world, dt);
		this.world.ship.pos = step.pos;
		this.advanceShipmentClock();
		this.stepFieldDiscovery(previous);
		this.leg.cruiseSpeedKms = step.speedKms;
		this.leg.closingKms = step.closingKms;
		this.world.ship.vel = scale(nose, step.speedKms);
		this.chargeAu = chargeAfterTravel(this.chargeAu, step.travelledKm);
		if (step.dropped) {
			// The frame follows the physical event. Arrival matches the target;
			// proximity matches the blocker even when another target is selected.
			const matchBodyId =
				step.exit === "arrival" ? this.targetId : (step.exitBodyId ?? null);
			this.dropOut(
				step.exit === "proximity"
					? `dropped by proximity to ${step.exitBodyId ?? "a body"}`
					: `arrived at ${this.targetId ?? "target"}`,
				matchBodyId,
				step.exit === "proximity",
			);
			return;
		}
		// **After** the arrival test: a frame that both arrives and runs the tank
		// dry is an arrival — the ship is at its target, and reporting an
		// empty tank instead would drop it there in the wrong frame.
		if (step.starved) this.dropOut("drive charge exhausted");
	}

	/**
	 * Steer a plain cruise leg at the station it was engaged on (see
	 * `cruiseTrackId`): the detour's last leg, without the detour. Always `true`,
	 * because tracking cannot fail — with no station left to track it lets go
	 * and the leg flies on as a nose-locked one.
	 */
	private stepCruiseTrack(dt: number): boolean {
		if (!this.leg.cruiseTrackId) return true;
		const target = this.targetBody();
		if (!target || this.leg.cruiseTrackId !== this.targetId) {
			this.leg.cruiseTrackId = null;
			return true;
		}
		const guided = stepCruiseGuidance({
			guidance: null,
			pos: this.world.ship.pos,
			nose: this.nose(),
			target,
			masses: this.masses(),
			targetParentId: this.targetParentId(),
			dt,
			speedKms: this.leg.cruiseSpeedKms,
			steerDirect: true,
		});
		this.leg.throttle = guided.throttle;
		const desired = this.detourDirection.set(
			guided.nose.x,
			guided.nose.y,
			guided.nose.z,
		);
		this.detourCurrentNose
			.copy(this.detourForward)
			.applyQuaternion(this.orientation);
		this.detourOrientation.setFromUnitVectors(this.detourCurrentNose, desired);
		this.orientation.premultiply(this.detourOrientation).normalize();
		return true;
	}

	/** Turn toward the current internal waypoint; physical motion remains cruise. */
	private stepDetour(dt: number): boolean {
		if (!this.leg.detour) return this.stepCruiseTrack(dt);
		if (this.leg.detour.targetId !== this.targetId) {
			this.leg.detour = null;
			this.leg.throttle = 1;
			return true;
		}
		const target = this.targetBody();
		if (!target) {
			this.leg.detour = null;
			this.leg.throttle = 1;
			return true;
		}
		const guided = stepCruiseGuidance({
			guidance: this.leg.detour,
			pos: this.world.ship.pos,
			nose: this.nose(),
			target,
			masses: this.masses(),
			targetParentId: this.targetParentId(),
			dt,
			speedKms: this.leg.cruiseSpeedKms,
			steerDirect: false,
		});
		if (guided.error) {
			const id = guided.error.blockerId;
			this.dropOut(`detour unavailable: ${this.bodyFor(id)?.name ?? id}`);
			return false;
		}
		this.leg.detour = guided.guidance;
		this.leg.throttle = guided.throttle;
		const desired = this.detourDirection.set(
			guided.nose.x,
			guided.nose.y,
			guided.nose.z,
		);
		this.detourCurrentNose
			.copy(this.detourForward)
			.applyQuaternion(this.orientation);
		this.detourOrientation.setFromUnitVectors(this.detourCurrentNose, desired);
		this.orientation.premultiply(this.detourOrientation).normalize();
		return true;
	}

	/**
	 * Where the camera is in *sim* space.
	 *
	 * Cockpit by default (#5): a few metres ahead of the hull's centre, so the
	 * view is from the nose and the cube is not in it. Chase is the toggle, and
	 * keeps the offsets the scaffold tuned by eye.
	 */
	private cameraPos() {
		if (this.view === "cockpit") {
			const eye = cockpitEyeKm(this.cabinId, this.minerSeat);
			const world = new THREE.Vector3(eye.x, eye.y, eye.z).applyQuaternion(
				this.orientation,
			);
			return add(this.world.ship.pos, v3(world.x, world.y, world.z));
		}
		// Behind and above in the ship's own frame, turned by the orbit's one
		// rotation (`chase-orbit.ts`). `cameraRotation` applies the same
		// rotation, so the rig turns as one piece and the hull stays where it
		// was in frame from every pose.
		const local = orbitOffsetKm(this.leg.chaseOrbit);
		const offset = this.chaseOffset
			.set(local.x, local.y, local.z)
			.applyQuaternion(this.orientation);
		return add(this.world.ship.pos, v3(offset.x, offset.y, offset.z));
	}

	/** Aim the per-layer direct lights at the star. The sun and hemisphere still
	 *  track the star per-frame; the environment map is baked in the world frame
	 *  by node #433 and no longer rotated here.
	 *
	 *  A camera at zero distance from its star changes nothing: the `d === 0`
	 *  guard keeps the previous frame's aim, which is right for one degenerate
	 *  frame and ends as soon as the ship moves. */
	private aimLayerLights(starPos: Vec3, camPos: Vec3): void {
		const toStar = sub(starPos, camPos);
		const d = length(toStar);
		if (d === 0) return;
		STAR_DIR.set(toStar.x / d, toStar.y / d, toStar.z / d);
		// Node #433: the environment is baked in the world frame and no longer
		// rotated per frame. `Scene.environmentRotation` stays at identity: the
		// haze and gas are fixed in the world frame (#100's closing: one
		// shortest-arc quaternion cannot carry a star *and* a band), and the bake
		// carries no star to track. The star's light is these two lights, which
		// is why they are the only thing aimed here.
		for (const rig of this.layerLights) {
			rig.sun.position.copy(STAR_DIR);
			rig.hemisphere.position.copy(STAR_DIR);
		}
	}

	private get layerCameras() {
		return [
			this.backdropCamera,
			this.farCamera,
			this.approachCamera,
			this.nearCamera,
			this.cabinCamera,
		] as const;
	}

	private applyViewFov() {
		const fov =
			this.view === "cockpit"
				? COCKPIT_FOV_DEG[this.settings.value.cockpitFov]
				: CHASE_FOV_DEG;
		if (this.nearCamera.fov === fov) return;
		for (const camera of this.layerCameras) {
			camera.fov = fov;
			camera.updateProjectionMatrix();
		}
		this.focalPx = focalPx(this.renderer.getSize(new THREE.Vector2()).y, fov);
	}

	cabinPlanetshineReading() {
		return this.cabinPlanetshine?.reading() ?? null;
	}

	private updateCabinPlanetshine() {
		const light = this.cabinPlanetshine;
		if (!light) return;
		const options = {
			mask: !import.meta.env.DEV || this.cabinPlanetshineMask,
			highlight: !import.meta.env.DEV || this.cabinPlanetshineHighlight,
		};
		const gain = import.meta.env.DEV
			? this.cabinPlanetshineGain
			: COURIER_PLANETSHINE_GAIN;
		const star = this.starBody;
		const ship = this.world.ship.pos;
		const canReceive =
			this.drawsCabin &&
			this.dock.phase === "flying" &&
			this.witchspace.kind === "idle" &&
			star &&
			gain;
		const largest = canReceive
			? largestApparentPlanet(this.world.system.bodies, ship)
			: null;
		const parent = largest?.body;
		const angularRatio = largest?.ratio ?? 0;
		const fade = THREE.MathUtils.smoothstep(angularRatio, 0.02, 0.04);
		const disk =
			parent?.appearance && star && fade
				? parentDiskLight(
						ship,
						{
							pos: parent.pos,
							radiusKm: parent.radiusKm,
							surface: parent.appearance.surface,
						},
						star.pos,
					)
				: null;
		light.update(disk, this.orientation, angularRatio, gain * fade, options);
	}

	private updateStationPlanetshine(
		station: StationMesh,
		body: Body,
		starPos?: Vec3,
	) {
		const light = station.planetshine;
		if (!light) return;
		const gain = import.meta.env.DEV
			? this.coriolisPlanetshineGain
			: CORIOLIS_PLANETSHINE_GAIN;
		const hostId = stationHostIdOf(this.world.system, body.id);
		const parent = hostId && this.world.system.byId.get(hostId);
		if (!gain || !starPos) {
			light.update(null, 0);
			return;
		}
		const disk = parentDiskLight(
			body.pos,
			parent && parent.appearance
				? {
						pos: parent.pos,
						radiusKm: parent.radiusKm,
						surface: parent.appearance.surface,
					}
				: null,
			starPos,
		);
		light.update(disk, gain);
	}

	/**
	 * Place everything relative to the camera, and draw.
	 *
	 * This is where float64 becomes float32, and it is the only place that
	 * conversion is allowed to happen: every `mesh.position.set` below takes the
	 * *difference* of two sim positions, which is small, rather than a sim
	 * position, which is not.
	 */
	render(dt = 0) {
		this.applyViewFov();
		// #535: the opening films the ship from outside, from a camera its shot
		// places; everything else about the frame is the chase view's.
		const death = this.deathSequence;
		const outside =
			death &&
			(death.beat === "outside" || death.beat === "fade") &&
			death.camera;
		let shotCam = death ? outside || null : this.openingCamera();
		if (outside && death) {
			const up = new THREE.Vector3(
				outside.up.x,
				outside.up.y,
				outside.up.z,
			).applyAxisAngle(
				new THREE.Vector3(
					outside.forward.x,
					outside.forward.y,
					outside.forward.z,
				),
				death.outsideS * 0.025,
			);
			shotCam = { ...outside, up: v3(up.x, up.y, up.z) };
		}
		const camPos = shotCam?.pos ?? this.cameraPos();
		this.updateTrafficPresentation(camPos);
		this.updateTrafficRifts(
			camPos,
			shotCam ? this.shotRotation(shotCam) : this.cameraRotation(),
		);
		this.updateEncounterPresentation(camPos);
		this.updateRelayPresentation(camPos);
		this.updateDerelictPresentation(camPos);
		this.updateTenderPresentation(camPos);
		this.killExplosions.update(this.world.gameTime, camPos);
		if (death?.exploding)
			this.deathExplosions.update(death.explosionAgeS, camPos);
		this.updateFields(camPos);
		this.presentDirector(camPos);

		// §5: the streaks are a marker on the regime, keyed to the *log* of the
		// speed. A linear fraction of `v_max` sits at nearly zero for the whole
		// approach and then snaps on, which is the one thing a cue must not do.
		const p = this.cruiseParams;
		const span = Math.log(p.vMaxKms / p.vMinKms);
		const intensity =
			this.leg.regime === "cruise" && this.leg.cruiseSpeedKms > p.vMinKms
				? Math.log(this.leg.cruiseSpeedKms / p.vMinKms) / span
				: 0;
		const shownIntensity = this.cruiseLightHeldAt ?? intensity;
		this.warp.update(shownIntensity, this.orientation, dt);
		this.presentCruiseLight(shownIntensity, dt);
		this.presentWitchspace(dt, camPos);

		const viewRotation = shotCam
			? this.shotRotation(shotCam)
			: this.cameraRotation();
		// All three cameras share the ship's head-look orientation and sit at the
		// origin. The cockpit mesh keeps the ship orientation, so this is a pan
		// inside the hull rather than a yaw of the world or a flight-control input.
		for (const cam of [
			this.backdropCamera,
			this.farCamera,
			this.approachCamera,
			this.nearCamera,
			this.cabinCamera,
		]) {
			cam.position.set(0, 0, 0);
			cam.quaternion.copy(viewRotation);
		}
		this.cockpit.mesh.quaternion.copy(this.orientation);
		this.cockpit.mesh.visible = this.drawsCabin;
		this.showCanopy?.(this.courierDeckActive);
		// #651: the cabin's pass runs only on a frame that draws the cabin, and
		// the ambient occlusion follows what is drawn — on the cabin when it is
		// there, on the near layer when it is not. That is the principal's
		// ruling; the cabin's own corners were 22.5% of a `cockpit-arrival`
		// frame and the near layer's share of it was small (#241).
		if (this.mfd) {
			this.mfd.setFov(this.cabinCamera.fov);
			const dashboard = this.mfd.dashboard;
			dashboard.mesh.visible = this.courierDeckActive;
			if (dashboard.mesh.visible) {
				this.mfd.project(this.cabinCamera, this.orientation);
			} else if (this.cabinCamera.zoom !== 1) {
				this.cabinCamera.zoom = 1;
				this.cabinCamera.updateProjectionMatrix();
			}
		}
		this.cabinPass.enabled = this.cockpit.mesh.visible;
		this.updateCabinPlanetshine();
		if (this.cabinPass.enabled) this.aimAo(this.cabinScene, this.cabinCamera);
		else this.aimAo(this.nearScene, this.nearCamera);
		// After the cameras are aimed, so the rift's lens sits on the rift in
		// this frame rather than the last one.
		this.updateRiftLens();
		// The star sphere follows the camera so it never parallaxes — which is
		// what makes it read as infinitely far away rather than as a small ball
		// the ship is inside. The camera being at the origin means this is a
		// no-op today; it is written out because the moment the camera stops
		// being pinned there, its absence is a bug that takes an hour to see.
		// One write for both point layers, which is what the group is for.
		this.starGroup.position.copy(this.backdropCamera.position);
		this.combatRig?.render(this.view, viewRotation, camPos);

		// The star, resolved once at build time rather than scanned for per frame:
		// every body's sun direction is measured from it, and there is no path
		// that changes the system a game is in.
		const star = this.starBody;
		const starPos = star ? star.pos : ORIGIN;

		/**
		 * **This frame's answer is accumulated in locals and assigned after the
		 * loop**, so the read inside it is genuinely last frame's (sage, PR #256,
		 * round 5).
		 *
		 * Clearing the field here instead made it a *running max*: the first body
		 * reached always beat 0 and took the id, and so did every body that was
		 * the running max when its turn came — so a system whose bodies arrive in
		 * ascending apparent size handed the large pair to all of them, which is
		 * the 224 MB the policy exists to refuse. Three files said "last frame's
		 * answer by construction" and it was a running one.
		 */
		let widestId: string | undefined;
		let widestPx = 0;
		const halfResSurfaces: BodyVisual["surfaceMesh"][] = [];

		for (const body of this.world.system.bodies) {
			const mesh = this.meshes.get(body.id);
			if (!mesh) continue;
			// Components rather than a `Vec3`, because this runs per body per frame
			// and the object would be garbage the moment it is read — the trade
			// `vec3.ts`'s own docstring calls the wrong one inside a hot loop. Small
			// N today, and it grows with moons.
			const dx = body.pos.x - camPos.x;
			const dy = body.pos.y - camPos.y;
			const dz = body.pos.z - camPos.z;
			// The distance is computed here and the layer chosen from it, so the
			// mesh is placed in the same pass it may have just been reparented by —
			// a body that changed layer and kept last frame's position would be
			// drawn at the new scale in the old place, for one frame, in front of
			// the player.
			const was = this.layers.get(body.id);
			const distanceKm = Math.hypot(dx, dy, dz);
			const massive = isMassive(body.kind);
			const layer = massive
				? massiveLayerFor(
						was === "approach" ? "approach" : "far",
						distanceKm - body.radiusKm,
					)
				: layerFor(was === "near" ? "near" : "far", distanceKm);
			if (layer !== was) this.setLayer(body, layer);
			const k = scaleFor(layer);
			mesh.position.set(dx * k, dy * k, dz * k);

			// The surface shader's sun is a **per-body** direction, from this body
			// to the star — not the camera-to-star direction the lights below use.
			// At astronomical separations the two disagree by tens of degrees, and
			// the disagreement is exactly the terminator: a planet on the far side
			// of the star is a crescent, and a camera-derived direction would draw
			// it full.
			const visual = this.bodyVisuals.get(body.id);
			if (visual) {
				const sx = starPos.x - body.pos.x;
				const sy = starPos.y - body.pos.y;
				const sz = starPos.z - body.pos.z;
				// The star itself is at zero distance from the star. Its class does
				// not read `sunDir` — a star is not lit — so any unit vector will
				// do, and this avoids a divide by zero producing NaNs that would
				// propagate into the shared uniform.
				const sd = Math.hypot(sx, sy, sz);
				if (sd > 0) SUN_DIR.set(sx / sd, sy / sd, sz / sd);
				else SUN_DIR.set(0, 0, 1);
				// How big the star looks from this body, in radians — the width of
				// the penumbra #210's ring shadow is drawn with. Computed here for
				// the same reason `sunDir` is: it is a fact about where this body
				// is. Radius over distance, so a body an AU further out sees a
				// *smaller* star and gets a **sharper** shadow. The star itself
				// takes 0, which is the same "no answer needed" case the
				// direction's fallback covers.
				const starAngularRadius = sd > 0 ? (star?.radiusKm ?? 0) / sd : 0;
				visual.setSunDirection(SUN_DIR, starAngularRadius);
				// The world clock, not a frame counter: cloud drift and stellar
				// granulation are `f(gameTime)` like every other time-varying thing
				// (#6), so they survive a pause and a save.
				visual.setTime(this.world.gameTime);
				visual.setDetailQuality(this.settings.value.quality);

				/**
				 * #207's band, from the size this body actually looks.
				 *
				 * Here rather than beside `massiveLayerFor` above, because it is a
				 * different question about the same distance: the layer is where a
				 * body is drawn and this is which program draws it. Both read
				 * `distanceKm`, which is computed from sim positions a few lines up
				 * — never back out of an `Object3D`.
				 *
				 * **The pin is checked inside `applyReliefBand`, per body**, and
				 * there is deliberately no second flag on the `Game` beside it: two
				 * owners of one fact is how they come to disagree, and the panel
				 * pins by walking scenes with no handle to set a second one on.
				 */
				const radiusPx = projectedRadiusPx(
					body.radiusKm,
					distanceKm,
					this.focalPx,
				);
				if (
					useHalfResolution(
						layer,
						visual.surface,
						this.settings.value.quality,
						radiusPx,
					)
				)
					halfResSurfaces.push(visual.surfaceMesh);
				/**
				 * #208's band sits over #207's, and one call decides both.
				 *
				 * `bakedFacePx()` is `0` until this body's cube is complete, which
				 * is the dozen frames after a jump and every frame of a class that
				 * cannot bake — so the same call is what keeps a half-filled cube
				 * off the screen. It is also the *resolution of the cube this body
				 * actually has*, not the one its layer would like: a body still
				 * carrying the approach layer's 256 leaves the band further out
				 * than one that has re-baked at 512, and that is correct rather
				 * than an approximation.
				 */
				/**
				 * The cube's **size** follows the apparent radius too (#208).
				 *
				 * Here rather than at the layer handoff, because the layer is not the
				 * question: a 256 face reaches the tolerance at about
				 * 3.69 radii and a 512 at about 2.18, and which of those a body needs
				 * is a fact about how big it looks. Hysteresis lives inside
				 * `bakeFacePxFor` for the reason the band's does — a re-bake is
				 * twelve full-screen evaluations of the most expensive shader here.
				 */
				const held = this.bakeFacePx.get(body.id) ?? null;
				/**
				 * **One large pair in the system, and it goes to the nearest body.**
				 *
				 * `bakeFacePxFor` hands 512 to every body inside about 3.69 of its own
				 * radii, and a system can have several — so the memory census's
				 * "68.0 MB worst case" was a hope rather than a bound, with fourteen
				 * large pairs at 224 MB the thing actually permitted (sage, PR #256,
				 * round 4). The largest apparent radius wins because that is the body
				 * the resolution is for; every other body takes the small pair, which
				 * it would anyway unless two are close at once.
				 *
				 * Decided against the *previous* frame's widest, held in a field, so
				 * this stays a single pass over the bodies rather than a pass to find
				 * the winner and a pass to size everything. One frame of lag on a
				 * threshold nothing crosses abruptly — and the field is written after
				 * the loop, not during it, or the answer is a running max and every
				 * body in ascending order takes the large pair.
				 */
				if (radiusPx > widestPx) {
					widestPx = radiusPx;
					widestId = body.id;
				}
				const mayHoldLarge = body.id === this.widestBodyId;
				const wantFacePx = mayHoldLarge
					? bakeFacePxFor(radiusPx, this.focalPx, held)
					: BAKE_FACE_SIZES[0];
				// `canBake()` and not a stored flag: the perf panel can put a gas
				// giant's class on a rocky body, and a scheduler that asked anyway
				// threw out of the frame loop (sage, PR #256, round 3).
				if (visual.canBake() && held !== wantFacePx)
					this.rebake(body.id, wantFacePx);

				const facePx = visual.bakedFacePx();
				visual.applySurfaceBand(
					surfacePathFor(
						radiusPx,
						visual.surfacePath(),
						facePx > 0,
						this.focalPx,
						facePx,
					),
				);
			}

			// Stations are aimed and spun; everything else is a sphere and has no
			// orientation worth writing. Both numbers come from `stationPose` in
			// sim — the renderer mirrors the slot's phase rather than owning it
			// (`docking.md` §4.1), so a docking check never depends on frame
			// timing.
			const station = this.stationVisuals.get(body.id);
			if (station) {
				this.updateStationPlanetshine(station, body, star?.pos);
				const spinner = station.spinner;
				// Detail and lights, from the same distance the layer above was
				// chosen with and the same clock the pose is read at. A second
				// distance computed here would be one more thing to keep in step
				// with the layer rule.
				// The quality key rides along rather than being applied in
				// `applyQuality`: a station built after the setting changed would
				// otherwise draw its clutter for one frame at low, and the
				// alternative — a live registry of every station's greeble meshes
				// — is a set the renderer would have to remember to empty.
				updateStationVisuals(
					station,
					this.world.gameTime,
					distanceKm,
					this.settings.value.quality,
				);
				// Through the handle's own accessor, not a second copy of the same
				// argument triple: `poseOfStation` is documented as "the pose the
				// renderer is mirroring", and a probe asserting through it has to be
				// asserting the path the renderer actually takes.
				const pose = this.poseOfStation(body.id);
				// Local +Z is the aperture axis, which is the contract
				// `station-mesh.ts` is built to.
				STATION_AXIS.set(pose.axis.x, pose.axis.y, pose.axis.z);
				// **Aimed on the sim's own basis, which is what §4.1 always said
				// and what was not true until #126.** `setFromUnitVectors` took
				// local +Z onto the axis by the shortest turn — exact in the axis
				// and arbitrary in the roll about it — so the slot a player could
				// see sat 64.6° from the slot check 4 measures, on the trade
				// station, and 78.2° on the refinery. A ship parked by §12.2 was
				// two thirds of a right angle out of the slot it was in, which is
				// how it was reported: *"leaves the ship in a felt skewed
				// position"*.
				//
				// Local X goes on the phase-zero `across` and local Y on the `up`
				// that goes with it, so `spinner.rotation.z = phaseRad` reproduces
				// `slotBasis` exactly. This was built and withdrawn once, when the
				// reference was `anyPerpendicular` and jumped on its own `< 0.9`
				// branch as the axis swung; the reference is the station's
				// along-track direction now, and turns smoothly.
				const zero = slotBasis(frameAtPhase(this.apertureFrameOf(body.id), 0));
				STATION_ACROSS.set(zero.across.x, zero.across.y, zero.across.z);
				STATION_UP.set(zero.up.x, zero.up.y, zero.up.z);
				STATION_BASIS.makeBasis(STATION_ACROSS, STATION_UP, STATION_AXIS);
				mesh.quaternion.setFromRotationMatrix(STATION_BASIS);
				spinner.rotation.z = pose.phaseRad;
			}
		}
		// After camera-relative placement and spin. Bounds follow the actual station
		// parent, including near/far scale, and the current drawing-buffer height.
		for (const [id, handle] of this.interiorPresentations) {
			const station = this.stationVisuals.get(id)!;
			if (handle.group.visible)
				handle.lods.update(
					this.layers.get(id) === "far" ? this.farCamera : this.nearCamera,
					this.renderer.domElement.height,
				);
			for (const lamp of handle.lamps)
				lamp.visible =
					station.detail === "full" && this.settings.value.quality === "high";
		}
		// **After the loop, not inside it** — see the declaration above.
		this.widestBodyId = widestId;

		// The star also aims the light, in both scenes. Its direction is the same
		// at either scale, which is the property that let one light stand for two.
		// This is the *camera's* direction to the star and it lights the ship and
		// the stations; a planet's own surface shader uses its own, above.
		if (star) this.aimLayerLights(star.pos, camPos);

		// The fill follows the camera's orientation, so it stays over the viewer's
		// left shoulder however the ship is pointed — which is what makes it read
		// as lighting rather than as a second sun the player can fly around.
		for (const fill of this.fills)
			fill.position
				.fromArray(LIGHT_RIG.fill.direction)
				.normalize()
				.applyQuaternion(this.orientation);

		const shipRel = sub(this.world.ship.pos, camPos);
		this.shipMesh.position.set(shipRel.x, shipRel.y, shipRel.z);
		this.poseDrillMesh();
		this.shipMesh.quaternion.copy(this.orientation);
		this.anchorFleet();
		for (const parked of this.fleet)
			parked.mesh.position.set(
				parked.contact.pos.x - camPos.x,
				parked.contact.pos.y - camPos.y,
				parked.contact.pos.z - camPos.z,
			);
		// #130's ship half of the shared apparent-size band. Like stations, the
		// quality rides every frame so a traffic hull materialised after a setting
		// change is correct immediately; only generated clutter is gated, never an
		// emissive. All near-layer positions are camera-relative, so their length
		// is the exact distance the band asks for.
		const shipQuality = this.settings.value.quality;
		// The player's own hull draws every level the band names; any other
		// hull no more detail than its `nearest` (node #815).
		updateShipVisuals(
			this.shipMesh,
			this.shipMesh.position.length(),
			shipQuality,
			true,
		);
		if (this.raiderMesh.parent)
			updateShipVisuals(
				this.raiderMesh,
				this.raiderMesh.position.length(),
				shipQuality,
			);
		for (const mesh of this.trafficMeshes.values())
			if (mesh.parent)
				updateShipVisuals(mesh, mesh.position.length(), shipQuality);
		for (const parked of this.fleet)
			updateShipVisuals(
				parked.mesh,
				parked.mesh.position.length(),
				shipQuality,
			);
		if (death?.cause === "eject") {
			this.shipMesh.traverse((object) => {
				if (isShipLight(object)) object.visible = false;
			});
		}
		const shipClock = this.world.gameTime;
		advanceAuthoredHabitat(this.shipMesh, shipClock);
		if (this.raiderMesh.parent)
			advanceAuthoredHabitat(this.raiderMesh, shipClock);
		for (const mesh of this.trafficMeshes.values())
			if (mesh.parent) advanceAuthoredHabitat(mesh, shipClock);
		for (const parked of this.fleet)
			advanceAuthoredHabitat(parked.mesh, shipClock);
		// The hull is the camera in cockpit view, and drawing a cube around the
		// near plane fills the screen with its inside faces.
		// #535's prologue is empty space: the ship has not arrived yet.
		const hullShown = death
			? death.hullVisible
			: this.view === "chase" && this.opening?.shot !== "forming";
		const drillView =
			!death &&
			this.view === "cockpit" &&
			seatSeesHull(this.view, HULL_SPECS[this.flownHull]) &&
			this.opening?.shot !== "forming";
		cockpitDrillView(
			this.shipMesh,
			drillView
				? {
						seen:
							COCKPIT_SEEN_PARTS.get(
								cockpitSeenParts(
									this.drill.extension,
									this.cabinId,
									this.minerSeat,
								),
							) ?? new Set(),
					}
				: null,
		);
		this.shipMesh.visible = hullShown || drillView;
		// The plumes ride the hull and are seen when it is (#621).
		const plumes = this.ventPlumes.object;
		plumes.position.copy(this.shipMesh.position);
		plumes.quaternion.copy(this.shipMesh.quaternion);
		plumes.visible = hullShown && !death;
		// Hidden, it draws nothing, so it is not written either.
		if (plumes.visible)
			this.ventPlumes.update(this.ventFiring, this.world.gameTime);
		// **And on every NPC hull that keeps a firing table** (node #637): the
		// raider from the encounter's contact, an engaged carrier from its
		// flight. Projected Traffic is a schedule, not a Hull step, so it has no
		// table and draws none; nor does the raider while the interdiction's
		// lock turns it, which fires no vent.
		const view = this.leg.encounterView;
		if (view)
			this.npcPlumes.draw(
				this.raiderMesh,
				RAIDER_HULL_ID,
				view.firing,
				this.world.gameTime,
			);
		for (const [key, engagement] of this.trafficEngagements) {
			const mesh = this.trafficMeshes.get(key);
			if (mesh)
				this.npcPlumes.draw(
					mesh,
					engagement.hullId,
					engagement.flight.firing,
					this.world.gameTime,
				);
		}
		this.npcPlumes.endFrame();
		// The shipyards' baked work lights on the hulls inside them (#818).
		// Every frame, so a ship that left a yard or a system draws none.
		const yards: YardWorkLight[] = [];
		for (const station of this.stationVisuals.values())
			if (station.root.userData.workLight)
				yards.push(station.root.userData.workLight);
		lightShipsByWorkLights(yards, [this.shipMesh], this.trafficMeshes.values());

		// **#241's gate, then #201's shadow camera** — in that order, because the
		// gate decides whether there is a shadow to fit at all and
		// `fitShadowCamera` reads `castShadow` on its first line.
		//
		// Stepped every frame whatever the gate says, including while it is shut:
		// a gate that stopped being advanced when it closed could never open
		// again. And stepped before the passes are drawn rather than after, so
		// the frame that opens it is the frame that draws with it.
		// **Before the passes, and strictly budgeted** (#208). A bake draws a
		// full-screen quad of the most expensive shader in the game into a cube
		// face; twelve of those per body, on a system that can hold fourteen
		// bakeable bodies, is the load-time stall the node forbids. One face a
		// frame spreads a system over about two seconds at 60 Hz, during which
		// every body is drawn procedurally exactly as it is today.
		this.stepBakes();

		this.syncInteriorFloods();
		this.syncCabinMirrors();

		this.occlusionGate = stepOcclusionGates(
			this.occlusionGate,
			this.buildStationSubjects(),
			this.fieldGateInput(),
		);
		this.applyOcclusion();
		this.fitShadowCamera();

		// **Cockpit only** (#200). A vignette is a lens artefact; in cockpit view
		// it reads as the canopy's own falloff and keeps the frame's corners from
		// competing with the instruments, and on an exterior shot with no lens in
		// the fiction it reads as a photograph of a spaceship.
		this.outputPass.setVignette(
			this.view === "cockpit" &&
				!this.cabinHidden &&
				this.settings.value.vignette === "on"
				? VIGNETTE_MAX
				: 0,
		);

		// After the cameras are aimed and the raider placed, so the beams land
		// where this frame's overlay puts its marks.
		this.drawCockpitBeams(camPos);
		this.updateDrillCamera();

		const attribution = this.frameAttribution;
		if (attribution?.snapshotMode === "full") this.renderer.info.reset();
		const renderStartedAt = attribution ? performance.now() : 0;
		// **Before `beginGpuFrame`, and unconditionally.** The mark is what the
		// cadence is built from and a frame the query ring skips is still a
		// frame; #352 split the two for exactly this call site.
		attribution?.markFrame(renderStartedAt);
		attribution?.beginGpuFrame(renderStartedAt);
		let restoreSurfaces = () => {};
		try {
			restoreSurfaces = this.planetHalfRes.begin(
				this.renderer,
				this.approachScene,
				this.approachCamera,
				halfResSurfaces,
			);
			this.composer.render();
		} finally {
			restoreSurfaces();
			attribution?.endGpuFrame();
		}
		if (attribution)
			attribution.recordCpu(
				"render submission/composer",
				performance.now() - renderStartedAt,
			);
		this.drawMarkers(camPos);
		if (this.courierDeckActive)
			this.mfd!.status(
				this.cockpit.text.readings,
				this.minedT > 0 || this.fragments.some((f) => f.ore),
			);
		else this.cockpit.text.flush();
		this.frames++;
	}

	/**
	 * Point the sun's shadow camera at this frame's near subject and cut its box
	 * to fit — #201.
	 *
	 * ## Which subject, and why it is not all of them
	 *
	 * One 2048² map serves a near layer whose subjects are four orders of
	 * magnitude apart, so the box is the thing that decides what a shadow can
	 * resolve. The rule is the node's, written out:
	 *
	 * - **cockpit view — the cabin alone.** The cabin is a ~30 m box *at* the
	 *   camera and a station is a kilometre of structure some kilometres away;
	 *   the union of the two is the station, and the cabin's shadows would be
	 *   drawn at a texel two metres across. The cabin is what the player looks
	 *   through and what the node's defect is about, so it wins and the station
	 *   ahead takes no shadow. That is a stated limit, not an oversight — it
	 *   took none before either, and the ambient occlusion still reaches it.
	 * - **otherwise — the hull, and whichever near-layer stations `shadowBox`
	 *   admits.** Not every one of them: the near layer reaches ten thousand
	 *   kilometres and a system has one to three stations, so the first version
	 *   of this unioned the fixture's second station 405 km away and cut a box
	 *   with a 455 m texel. `occlusion.ts` owns the two admissions and the
	 *   figures behind them. In `hull-chase` nothing else is near, so the box
	 *   is the hull alone and its texel is the smallest in the game; in
	 *   `station-flank` it spans the hull and the station it is beside, at a
	 *   measured 1.85 m — where an aperture and a boom cast cleanly, a greeble
	 *   casts something soft, and the bay's corners are the ambient occlusion's
	 *   job rather than this map's. The figures a run reports are
	 *   `scripts/probe-occlusion.mjs`'s to print and to bound; `hull-chase` has
	 *   no reading because no check frames it, which is worth saying rather
	 *   than filling in.
	 *
	 * ## Moving the light without moving the light
	 *
	 * `render` above has already put every sun's `position` on `STAR_DIR`, a
	 * unit vector, against a target at the origin — which is all the other two
	 * layers need, because a directional light's contribution is a direction.
	 * A shadow camera also reads the position, so this moves the pair: the
	 * target to the subject's centre and the light to `centre + STAR_DIR ×
	 * pushback`. The difference between them is still exactly `STAR_DIR`, so
	 * nothing the player sees is lit differently by this.
	 */
	private fitShadowCamera() {
		const sun = this.shadowSun;
		if (!sun) return;
		if (!sun.castShadow) {
			// **The target goes home, and that is a fix rather than tidiness.**
			// A directional light's contribution is `position - target`, and
			// `render` puts `position` back on `STAR_DIR` — a *unit* vector —
			// every frame. Leave the target at the last fitted subject's centre
			// and the difference is `STAR_DIR - centre`, which for a station four
			// kilometres away is barely `STAR_DIR` at all. So turning the shadow
			// off did not turn a shadow off: it swung the near layer's sun onto a
			// new bearing, and every shadow-on-against-off reading in
			// `probe-occlusion.mjs` was a comparison against a **relit** frame
			// rather than an unshadowed one. Sage found it; the exterior figure
			// went from a confident 0.467% to 0.003% when the two arms started
			// differing only by the shadow.
			this.shadowTarget.position.set(0, 0, 0);
			return;
		}
		const candidates = this.shadowCandidates;
		candidates.length = 0;
		if (this.view === "cockpit") {
			if (this.cockpit.mesh.visible)
				candidates.push(subjectOf(this.cockpit.mesh));
		} else {
			if (this.shipMesh.visible) candidates.push(subjectOf(this.shipMesh));
			// Already built this frame, for #241's gate a few lines up in
			// `render`. Rebuilding them here would walk every station's world
			// matrix a second time for the same answer.
			for (const station of this.stationSubjects) candidates.push(station);
		}
		const subject = shadowBox(candidates);
		if (!subject) {
			// Nothing in the near layer this frame. Leave the map as it was
			// rather than fitting a degenerate box: three still renders it, and
			// an empty one is a map of nothing that shadows nothing.
			sun.castShadow = false;
			this.shadowSunIdle = true;
			return;
		}
		if (this.shadowSunIdle) {
			sun.castShadow = true;
			this.shadowSunIdle = false;
		}
		const fit = shadowFit(subject.radiusKm);
		// A reference axis the star is not on. `lookAt` builds the camera's frame
		// from the view direction and `up`, and returns a degenerate one — every
		// shadow NaN, the map black — when the two are parallel. `STAR_DIR`
		// sweeps the whole sphere over a system crossing, so it passes through
		// the world's up axis for real rather than in principle.
		const camera = sun.shadow.camera;
		if (Math.abs(STAR_DIR.y) > 0.99) camera.up.set(1, 0, 0);
		else camera.up.set(0, 1, 0);
		this.shadowTarget.position.set(...subject.center);
		sun.position.set(
			subject.center[0] + STAR_DIR.x * fit.pushbackKm,
			subject.center[1] + STAR_DIR.y * fit.pushbackKm,
			subject.center[2] + STAR_DIR.z * fit.pushbackKm,
		);
		camera.left = -fit.halfExtentKm;
		camera.right = fit.halfExtentKm;
		camera.top = fit.halfExtentKm;
		camera.bottom = -fit.halfExtentKm;
		camera.near = fit.nearKm;
		camera.far = fit.farKm;
		camera.updateProjectionMatrix();
		sun.shadow.bias = fit.bias;
		sun.shadow.normalBias = fit.normalBias;
		// Held for `probe-occlusion.mjs`, which cannot otherwise tell a box that
		// was fitted from one that was left at three's 5-unit default — both
		// render, and only one of them renders the right thing.
		this.shadowTexelKm = fit.texelKm;
	}

	/**
	 * Point the ambient occlusion at one scene and its camera (#651, D6).
	 *
	 * `scene` and `camera` are public fields of `GTAOPass`, and the pass
	 * derives everything else from them on every render rather than once:
	 * its normal-and-depth buffer is a fresh `renderer.render(this.scene,
	 * this.camera)`, and the AO and denoise materials' near, far, projection,
	 * inverse projection and world matrix are copied off `this.camera` before
	 * each draw (three's `GTAOPass.render`). The one camera-derived state it
	 * keeps is `depthRenderMaterial`'s near and far, which only its debug
	 * output reads. `probe-cabin-pass` checks that the AO lands on the cabin.
	 */
	private aimAo(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
		if (!this.gtaoPass) return;
		this.gtaoPass.scene = scene;
		this.gtaoPass.camera = camera;
	}

	/** Give a sun a shadow map and a target of its own in `scene` — the near
	 *  sun and the cabin's sun both, so a shadow setting lands on both (#651). */
	private armShadowSun(
		sun: THREE.DirectionalLight,
		target: THREE.Object3D,
		scene: THREE.Scene,
	) {
		sun.shadow.mapSize.set(SHADOW_MAP_TEXELS, SHADOW_MAP_TEXELS);
		target.name = "sun-shadow-target";
		scene.add(target);
		sun.target = target;
	}

	/**
	 * Light the cabin with a world point light (#651).
	 *
	 * The cabin is in its own scene, so no world light reaches it unless asked;
	 * the principal's ruling is that the bay's lights do. This puts a copy of
	 * `light` in the cabin's scene, carried into the cabin's frame by
	 * `cabinLight` every frame — a lamp 30 m from the eye has to stand 3 km
	 * from the cabin's origin, or it stands inside the cabin. The copy is drawn
	 * only while `light` is: visible, and in the near layer. Returns the undo.
	 *
	 * **Nothing in the game calls this yet.** The bay has no point lights until
	 * #205 adds them, and #205 is where they are registered here; until then the
	 * principal's ruling is a mechanism with no light behind it, which
	 * `probe-cabin-pass` exercises with a lamp of its own. A copy is a light in
	 * the cabin's scene, so three recompiles the cabin's programs when one is
	 * added — and only then: a copy whose source is not drawn goes dark by
	 * intensity rather than by `visible`, so the cabin's light count stays put.
	 */
	mirrorIntoCabin(light: THREE.PointLight): () => void {
		// **Counted, so one caller's undo cannot dark another's light.** Two
		// registrations of one lamp share one copy, and the copy goes only when
		// the last of them is undone; each undo counts once however often it
		// is called.
		let mirror = this.cabinMirrors.get(light);
		if (!mirror) {
			const copy = new THREE.PointLight();
			copy.name = `cabin-mirror:${light.name}`;
			this.cabinScene.add(copy);
			mirror = { copy, holders: 0 };
			this.cabinMirrors.set(light, mirror);
		}
		mirror.holders++;
		let held = true;
		return () => {
			if (!held) return;
			held = false;
			this.unmirrorFromCabin(light);
		};
	}

	private unmirrorFromCabin(light: THREE.PointLight) {
		const mirror = this.cabinMirrors.get(light);
		if (!mirror || --mirror.holders > 0) return;
		mirror.copy.removeFromParent();
		mirror.copy.dispose();
		this.cabinMirrors.delete(light);
	}

	/** Light the nearest near-layer interior through `interiorFloodPool`, after
	 *  the world is placed for this frame. A flood counts as drawn only while
	 *  it and every ancestor are visible up to the near scene, the rule
	 *  `syncCabinMirrors` uses; every other copy goes dark. */
	private syncInteriorFloods() {
		const drawnInNear = (o: THREE.Object3D) => {
			let root = o;
			if (!root.visible) return false;
			while (root.parent) {
				root = root.parent;
				if (!root.visible) return false;
			}
			return root === this.nearScene;
		};
		this.nearCamera.getWorldPosition(FLOOD_CAMERA);
		let chosen: THREE.PointLight[] | undefined;
		let best = Infinity;
		for (const handle of this.interiorPresentations.values()) {
			if (handle.lamps.length === 0 || !drawnInNear(handle.group)) continue;
			const d = handle.group
				.getWorldPosition(FLOOD_SCRATCH)
				.distanceToSquared(FLOOD_CAMERA);
			if (d < best) {
				best = d;
				chosen = handle.lamps;
			}
		}
		for (let i = 0; i < this.interiorFloodPool.length; i++) {
			const copy = this.interiorFloodPool[i];
			const lamp = chosen?.[i];
			if (!lamp || !drawnInNear(lamp)) {
				copy.intensity = 0;
				continue;
			}
			lamp.getWorldPosition(copy.position);
			copy.color.copy(lamp.color);
			copy.intensity = lamp.intensity;
			copy.distance = lamp.distance;
			copy.decay = lamp.decay;
		}
	}

	/** Put each mirrored light where `cabinLight` says, after the world is
	 *  placed for this frame and before anything is drawn. */
	private syncCabinMirrors() {
		for (const [light, { copy }] of this.cabinMirrors) {
			let drawn = light.visible;
			let root: THREE.Object3D = light;
			while (drawn && root.parent) {
				root = root.parent;
				drawn = root.visible;
			}
			if (!drawn || root !== this.nearScene) {
				copy.intensity = 0;
				continue;
			}
			light.getWorldPosition(MIRROR_SCRATCH);
			const w = MIRROR_LIGHT;
			w.positionKm[0] = MIRROR_SCRATCH.x;
			w.positionKm[1] = MIRROR_SCRATCH.y;
			w.positionKm[2] = MIRROR_SCRATCH.z;
			w.distanceKm = light.distance;
			w.intensity = light.intensity;
			w.decay = light.decay;
			const carried = cabinLightInto(w, MIRROR_CARRIED);
			copy.position.fromArray(carried.positionKm);
			copy.distance = carried.distanceKm;
			copy.intensity = carried.intensity;
			copy.decay = carried.decay;
			copy.color.copy(light.color);
		}
	}

	/** Whether `fitShadowCamera` turned the sun's shadow off for want of a
	 *  subject, so it knows to turn it back on rather than leaving the quality
	 *  gate's answer overwritten. */
	private shadowSunIdle = false;
	/** The footprint of one shadow texel on the last frame's subject, in
	 *  kilometres — the figure a framing's shadow quality is read from. */
	shadowTexelKm = 0;

	private animate = () => {
		this.animationFrame = requestAnimationFrame(this.animate);
		// Before the step, so a press and the frame it belongs to are the same
		// frame. Exactly one caller: `poll` computes its edges against the
		// previous call, so a second one in the same frame reports no presses.
		this.pollPad();
		// #371: the pointer goes with the surface `pollPad` just read. Why it is
		// taken here and not at the screens that draw a console is
		// `reconcilePointerLock`'s to say, and this line is not a second copy.
		this.reconcilePointerLock();
		const now = performance.now();
		const dt = this.lastTime
			? Math.min(MAX_DT, (now - this.lastTime) / 1000)
			: 0;
		this.lastTime = now;
		this.death.tick();
		// After `dt` and before the step: the chart's camera is not flight, and
		// it must keep turning while §12 has flight suspended.
		this.stepChartOrbit(dt);
		// Compose even while the world is held; panels still own their input.
		if (pointerOwner(this.view, this.photoMode) === "orbit") {
			this.orbitChase();
			if (contextFliesShip(this.padContext())) this.stepKeyOrbit(dt);
		}
		const updateStartedAt = this.frameAttribution ? performance.now() : 0;
		// **The clock is held, not the loop** (§11.2): `lastTime` above still
		// moves, so the frame after Continue carries one frame of time rather than
		// everything since the page opened.
		if (dt > 0 && !this.simulationHeld) {
			// #535: the opening owns the clock while it runs, and steps the sim
			// at its own fixed step however long this frame was.
			const opening = this.opening;
			if (opening && !opening.done) {
				opening.frame(this.openingSim, dt);
				if (opening.done) this.endOpening();
			} else this.step(dt);
			// #562 D2's play log: seconds with the clock running. A new record
			// and no save (#631): `ladderAfterPlay` says why.
			this.ladders = ladderAfterPlay(this.ladders, dt);
		} else this.ejectControl.idle();
		// Every frame, paused ones too: a paused burn does not keep its drive
		// (the principal's ruling on #544), which needs the sound to hear the
		// pause rather than keep the last level it was given.
		this.stepFlightSound(this.simulationHeld ? 0 : dt);
		this.conductor.step(this.simulationHeld ? 0 : dt, dt);
		// The combat loops too: a held clock stops the step that would let a
		// beam or a sizzle go, so the frame loop lets go of them here (#545).
		this.audio.weapons(
			this.simulationHeld ? SILENT_WEAPONS : this.leg.weaponMix,
		);
		if (this.simulationHeld || !this.drillCutter()) this.audio.drill(0, 0);
		if (this.frameAttribution)
			this.frameAttribution.recordCpu(
				"simulation/step",
				performance.now() - updateStartedAt,
			);
		this.stepAdaptiveResolution();
		const renderEligible = this.sceneRenderEligible();
		if (renderEligible) this.render(dt);
		else if (
			this.lastFrameRendered ||
			(this.courierDeckActive && this.mfd!.motion.needsProjection)
		)
			this.renderLastDockedFrame(dt);
		this.lastFrameRendered = renderEligible;
		this.updateCockpit();
		if (this.legacyHud) this.updateHud();
		deathFrameView.afterDockDraw(this.commanderOverlay?.isOpen() ?? false);
		this.openingOverlay?.update(
			!this.deathSequence && this.openingActive ? this.openingLine() : null,
		);
		// Here and not in `updateCockpit`, which returns early in chase: §5.3's
		// badge shows in every view.
		// Not while the Commander overlay is open: it states the fault itself, and
		// the badge showed dimly behind it at a boot fault (the principal's call).
		this.updateCommsGlass();
		this.saveBadge?.update(
			this.saveFaultShown() && !this.commanderOverlay?.isOpen(),
		);
	};

	private lastFrameRendered = true;
	private glassReadoutsSuppressed = false;

	private renderLastDockedFrame(dt: number) {
		this.glassReadoutsSuppressed = true;
		try {
			this.render(dt);
		} finally {
			this.glassReadoutsSuppressed = false;
		}
	}

	private sceneRenderEligible() {
		return sceneRenderEligible({
			dockPhase: this.dock.phase,
			view: this.view,
			headLook: this.headLook,
		});
	}

	private readonly chaseOffset = new THREE.Vector3();

	/**
	 * Pin the review avenue in front of the ship, once.
	 *
	 * Laid out along the ship's own axes rather than the world's: the ship does
	 * not boot facing -Z, it boots facing the station, and an avenue built on
	 * the world axes put thirty-six hulls out of frame with nothing wrong in
	 * any of the numbers. Deferred to the first frame because `buildShip` runs
	 * before that boot facing is settled, so a basis read in the constructor is
	 * the identity one and quietly wrong.
	 */
	private anchorFleet() {
		if (this.fleetAnchored || !this.fleet.length) return;
		this.fleetAnchored = true;
		const anchor = this.world.ship.pos;
		const facing = this.orientation;
		// Nose back down the avenue, so the player meets bows rather than tails.
		const about = new THREE.Quaternion().setFromAxisAngle(HEAD_AXIS, Math.PI);
		for (const parked of this.fleet) {
			const offset = new THREE.Vector3(
				parked.slot.x,
				parked.slot.y,
				parked.slot.z,
			).applyQuaternion(facing);
			parked.contact.pos = v3(
				anchor.x + offset.x,
				anchor.y + offset.y,
				anchor.z + offset.z,
			);
			parked.mesh.quaternion.copy(facing).multiply(about);
		}
	}

	private cameraRotation() {
		if (this.view === "chase") {
			const q = orbitRotation(this.leg.chaseOrbit);
			this.headRotation.set(q.x, q.y, q.z, q.w);
		} else {
			const direction = this.courierDeckActive ? "forward" : this.headLook;
			const yaw = { forward: 0, left: Math.PI / 2.7, right: -Math.PI / 2.7 }[
				direction
			];
			this.headRotation.setFromAxisAngle(HEAD_AXIS, yaw);
		}
		return this.viewRotation.copy(this.orientation).multiply(this.headRotation);
	}

	/**
	 * Spend this frame's pointer delta on the chase orbit (node #691), or drop
	 * it where the pointer is not the glass's: the same `contextFliesShip`
	 * that lets it steer in the cockpit, so a console, the Galaxy Map, the
	 * pause menu or the Postcard screen takes the orbit with the ship.
	 */
	private orbitChase() {
		const { dx, dy } = this.takePointer();
		if (this.openingActive || !contextFliesShip(this.padContext())) return;
		this.leg.chaseOrbit = orbitByPointer(this.leg.chaseOrbit, dx, dy);
	}

	/** The held `1`/`3` swing, one frame of it. Each caller keeps its own gate:
	 *  `step` in flight, the frame loop while Photo mode holds the world. */
	private stepKeyOrbit(dt: number) {
		const orbit = this.chaseOrbitInput();
		if (orbit !== 0)
			this.leg.chaseOrbit = {
				...this.leg.chaseOrbit,
				yawRad: wrapAngle(this.chaseYaw + orbit * CHASE_ORBIT_RATE * dt),
			};
	}

	private togglePhotoMode() {
		this.releaseHeldKeys();
		this.mouseFiring = false;
		this.takePointer();
		if (this.photoMode) {
			this.photoMode = false;
			this.view = this.photoPreviousView;
		} else {
			this.photoPreviousView = this.view;
			this.photoMode = true;
			this.view = "chase";
			this.setHeadLook("forward");
		}
		this.updatePhotoNotice();
	}

	private updatePhotoNotice() {
		if (this.deathSequence) {
			this.photoNotice?.remove();
			this.photoNotice = null;
			return;
		}
		if (!this.photoNotice) {
			this.photoNotice = document.createElement("div");
			this.photoNotice.dataset.photoControls = "";
			this.photoNotice.style.cssText =
				"position:fixed;right:16px;bottom:16px;z-index:15;padding:8px 12px;color:#cce4ee;background:#07121ddd;border:1px solid #537384;border-radius:4px;font:13px system-ui;display:flex;gap:12px;align-items:center";
			document.body.append(this.photoNotice);
		}
		this.photoNotice.replaceChildren();
		const button = (text: string, action: () => void) => {
			const b = document.createElement("button");
			b.type = "button";
			b.textContent = text;
			b.addEventListener("click", action);
			// A focused button's activation keys are the button's, not the
			// ship's: bubbling to `onKey` ran `Enter` as `dock.launch` and ate
			// `Space` before its native click (sage round 6).
			b.addEventListener("keydown", photoButtonKey);
			this.photoNotice?.append(b);
		};
		if (this.photoMode) {
			const hint = document.createElement("span");
			hint.textContent =
				"PHOTO · paused · click view, then move to orbit · scroll to zoom";
			this.photoNotice.append(hint);
			button("Centre", () => this.command("view.orbitCentre"));
			button("Save postcard", () => this.command("system.postcard"));
			button("Exit Photo mode", () => this.command("view.photo"));
		} else button("Photo mode", () => this.command("view.photo"));
	}

	/**
	 * Stand the camera where a postcard composition puts it (#406). `clear` and
	 * `cockpit` are the cockpit eye, turned by `head`, with the cabin hidden or
	 * drawn; `exterior` is the chase camera orbited by `yawRad` and
	 * `elevationRad` (node #691). Assigned rather
	 * than routed through `setHeadLook`, which also moves the pointer lock and
	 * the consoles — a composition is a camera, not a pilot's action.
	 */
	private composePostcard(pose: PostcardPose) {
		if (pose.mode === "exterior") {
			this.view = "chase";
			this.leg.chaseOrbit = {
				yawRad: pose.yawRad ?? 0,
				elevationRad: clampElevation(pose.elevationRad ?? 0),
				...(pose.zoomScale !== undefined
					? { zoomScale: clampZoom(pose.zoomScale) }
					: {}),
			};
			this.cabinHidden = false;
		} else {
			this.view = "cockpit";
			this.headLook = pose.head ?? "forward";
			this.cabinHidden = pose.mode === "clear";
		}
	}

	/**
	 * The scene a postcard of this moment would carry, composed as `mode`.
	 *
	 * The head and the orbit come from the view the pilot is in: a cockpit
	 * composition from the chase view looks forward, and an exterior one from
	 * the cockpit is directly astern. **Picked field by field** — see
	 * `postcardRecipe` for why a whole object is never handed on.
	 */
	postcardScene(mode: PostcardMode): PostcardScene {
		const record = this.world.system.record;
		const q = this.orientation;
		return {
			seed: this.world.seed,
			galaxy: record.galaxy,
			system: record.index,
			timeS: this.world.gameTime,
			pos: [
				this.world.ship.pos.x,
				this.world.ship.pos.y,
				this.world.ship.pos.z,
			],
			orientation: [q.x, q.y, q.z, q.w],
			mode,
			head: this.view === "cockpit" ? this.headLook : "forward",
			yawRad: this.view === "chase" ? this.chaseYaw : 0,
			elevationRad: this.view === "chase" ? this.chaseElevation : 0,
			...(this.view === "chase" && this.leg.chaseOrbit.zoomScale !== undefined
				? { zoomScale: this.leg.chaseOrbit.zoomScale }
				: {}),
		};
	}

	/**
	 * The generated place a card is captioned with: the nearest body within
	 * `NEAR_FAR_KM`, by the rule `updateLocalFrameBody` falls back to. **Not
	 * `frameBody`**, which can be a proximity frame *held* from where the pilot
	 * flew in — history a recipe does not carry, so a viewer standing at the
	 * same point could caption another place (sage round 2).
	 */
	postcardPlace(): { place: string | null; system: string } {
		return {
			place: this.nearestBody()?.name ?? null,
			system: this.world.system.record.name,
		};
	}

	/**
	 * Draw this moment, composed as `pose`, at `width` x `height` and a pixel
	 * ratio of one, and hand it back as a 2D canvas (#406).
	 *
	 * **The copy is taken in the same task as the render.** The drawing buffer
	 * is not preserved, so it is only defined until the page next presents; a
	 * `drawImage` with an `await` between the two reads a cleared buffer. Two
	 * renders, not one: the first frame after a composition change is the one
	 * that builds whatever the new camera has come within reach of.
	 *
	 * **Between them, the planet bakes that camera queued are drained** (#208).
	 * The loop fills one cube face a frame and the viewer runs no loop, so a
	 * planet in the baked band — beyond about two radii (`planet-bake.ts`) —
	 * would otherwise rebuild on the procedural program against a sent card
	 * drawn from its cube. **On the sheet it changed which program, not what
	 * shows:** its one reading, the sheet's planet at 2.6 radii, moved no pixel past
	 * 24/255 with the drain taken out — one planet at one range, not a law about
	 * the band. It is
	 * here so both cards come off one program, which is the thing a rebuild
	 * promises; a difference the bake one day introduces would then be the
	 * same on both. Drained with the bake step alone — a face is
	 * one full-screen quad, where a `render` would be the whole composer at the
	 * card's size per face (sage round 1). The live game has normally baked
	 * already and drains nothing.
	 *
	 * Everything the capture changes — the view, the head, the orbit, the
	 * cabin, the drawing size — is put back before it returns, and the next
	 * frame the loop draws is the pilot's own.
	 */
	capturePostcardFrame(
		pose: PostcardPose,
		width: number,
		height: number,
	): HTMLCanvasElement {
		const kept = {
			view: this.view,
			headLook: this.headLook,
			chaseOrbit: this.leg.chaseOrbit,
			cabinHidden: this.cabinHidden,
		};
		const out = document.createElement("canvas");
		out.width = width;
		out.height = height;
		try {
			this.composePostcard(pose);
			this.sizeDrawing(width, height, 1);
			// Twice: a body the first bake finishes can change band on the next
			// render and queue one more.
			let faces = 0;
			for (let pass = 0; pass < 2; pass++) {
				this.render(0);
				for (
					;
					this.bakeQueue.length > 0 && faces < POSTCARD_SETTLE_FACES;
					faces++
				)
					this.stepBakes();
			}
			if (this.bakeQueue.length > 0)
				console.warn(
					`postcard: ${this.bakeQueue.length} bake(s) still queued after ${faces} faces, so this card draws them on the procedural program`,
				);
			this.render(0);
			const ctx = out.getContext("2d");
			if (!ctx) throw new Error("postcard: no 2D context for the card");
			ctx.drawImage(this.renderer.domElement, 0, 0, width, height);
		} finally {
			this.view = kept.view;
			this.headLook = kept.headLook;
			this.leg.chaseOrbit = kept.chaseOrbit;
			this.cabinHidden = kept.cabinHidden;
			this.onResize();
			// Three renders at the card's size, and any bake faces, are one long
			// frame, and the controller would read it as the pilot's cost: the same
			// re-prime a resize gets, for the same reason.
			this.primeAdaptive("postcard captured");
		}
		return out;
	}

	private heldBerthAt(stationId: string, reservation: string | null) {
		return this.dock.stationId === stationId
			? (this.dock.berthId ?? reservation)
			: reservation;
	}
	private updateCockpit() {
		if (this.mfd && !this.courierDeckActive) this.mfd.hide();
		if (this.courierDeckActive && this.mfd!.hidden) this.headLook = "forward";

		if (this.deathSequence) {
			this.liveCockpit.setVisible(false);
			return;
		}
		this.updateEtaEstimate();
		if (this.view !== "cockpit") {
			this.liveCockpit.setVisible(false);
			return;
		}
		const target = this.targetBody();
		const centreKm = target ? length(sub(target.pos, this.world.ship.pos)) : 0;
		const targetKm = this.displayTargetKm(target, centreKm);
		const velocity = this.velocityReadout();
		const traffic = this.refreshScannerContacts();
		this.updateHologramContacts(this.scannerContacts);
		this.updateInstruments(target, targetKm, velocity);
		this.paintMinerFaces();
		const dockContext = this.dockedStationContext();
		// One projection per update, read by the Hold page (#445) and by the
		// request board's Deliver control (#446).
		const hold = holdSummary(this.commander, this.requests, this.commerceWorld);
		// One board per update: the console draws it and the first day asks it
		// whether a Local run is posted (#408). Station control's log is written
		// here, once, before the panel reads it.
		const requests = this.requestsView(dockContext, hold);
		const sweep = this.systemSweepPanel();
		if (this.courierDeckActive && this.mfd!.due(sweep.fitted)) {
			const cells = this.floorCells();
			const scan = this.scanReadout(target);
			const cue = courseCue(this.courseCueState());
			const eta = this.etaCache === null ? "CALC" : duration(this.etaCache);
			const director =
				this.mfd!.title === "Target" ? this.directorState() : null;
			const berth =
				target?.kind === "station"
					? this.heldBerthAt(
							target.id,
							this.dockingStates.get(target.id)?.berthId ?? null,
						)
					: this.dock.berthId;
			this.mfd!.draw({
				docked: this.dock.phase === "docked",
				held: !!this.launchHold,
				traffic,
				project: (radius) => {
					this.refreshScannerContacts(radius, this.radarBuffer);
					return this.radarBuffer;
				},
				approach:
					director && director.stationId === this.targetId ? director : null,
				fitted: this.hasDockingComputer,
				params: this.cruiseParams,
				scan: this.scanConsoleRow(scan),
				station: target?.kind === "station",
				computer: this.dockingComputer.engaged,
				used: hold.usedT,
				capacity: hold.capacityT,
				keys: (
					[
						"view.headPort",
						"view.headForward",
						"view.headStarboard",
						"view.radar",
					] as const
				).map(
					(id) =>
						boundNames(this.bindings, id, onKeyboard)[0] ??
						spoken(this.bindings, id),
				),
				legal: this.legalStanding(),
				velocity,
				assist: floorCellValue(cells, "ASSIST"),
				charge: floorCellValue(cells, "CHARGE"),
				regime: floorCellValue(cells, "MODE"),
				condition: this.condition,
				throttle: this.leg.throttle,
				heat: duelConsoleReadout(this.condition).heat,
				weapon: this.armedFireGroup.label(this.fireGroups),
				signals: this.hailRailValue(),
				name:
					scan.actor === undefined
						? (target?.name ?? "NO TARGET")
						: this.drawnName(scan.actor),
				kind:
					target?.kind === "rock"
						? this.surveyDesignation(target.id)
						: targetDesignation(target, scan.designation),
				distance: target ? range(targetKm) : "",
				eta: target ? eta : "—",
				rel: target ? relativeLabel(this.targetRelativeKms(), "") : "",
				berth:
					berth ??
					(this.dock.phase === "flying" ? "NO BERTH" : this.dock.phase),
				course: cue?.value ?? this.legalStanding(),
				cargo: "HOLD " + hold.usedT + " / " + hold.capacityT + " t",
				fuel: "FUEL " + this.commander.fuelLy.toFixed(1) + " LY",
				range: this.scannerRangeKm,
				contacts: this.scannerContacts,
				sweep: sweep.fitted,
				direction: this.targetDirection(),
				orientation: this.orientation,
				system: this.world.system.record.name,
			});
		}
		const firstDayFacts = this.firstDayFacts(requests.offers);
		this.noteFirstDayStep(firstDayFacts);
		this.liveCockpit.update({
			courier: this.courierDeckActive,
			visible: true,
			dockPhase: this.dock.phase,
			headLook: this.headLook,
			leftTab: this.leftTab,
			sweep,
			rightTab: this.rightTab,
			navRows: this.navRows(),
			navFilter: this.navFilter,
			systemName: this.world.system.record.name,
			contacts: this.scannerContacts,
			targetId: target?.id ?? null,
			targetName: target?.name ?? null,
			target: target
				? `${target.name} · ${range(targetKm)}${relativeLabel(
						this.targetRelativeKms(),
					)}`
				: "NO TARGET SELECTED",
			targetBearingDeg: target
				? targetArrowBearingDeg(
						this.world.ship.pos,
						target.pos,
						this.orientation,
					)
				: null,
			// What is aboard, from #443's projection — the one the trade
			// screen's hold line and the till's refusal already read, so the
			// three cannot disagree about it. **Not "the manifest":**
			// CONTEXT.md gives that noun to what an ordinary carrier carries.
			//
			// **One scan, not two.** Gating it on the open tab was written and
			// withdrawn — the closed arm has to hand the state *something*, and
			// a fabricated empty hold is a figure that is wrong rather than
			// absent. What it costs is one pass over the cargo map and the
			// accepted jobs, shared with the request board's reader below
			// rather than repeated for it (#446).
			hold,
			// The value column is a **docked** fact. Built from the console's
			// own priced rows — which are memoised — rather than from a second
			// market call, so the figure on this page is the figure the till
			// would pay, and `null` in flight rather than a stale one.
			holdBids: this.holdBids(dockContext),
			ladders: this.commanderPage(),
			rungNotice: this.rungNotice,
			mode: this.leg.regime === "cruise" ? "CRUISE" : "NORMAL FLIGHT",
			throttle: `${(this.leg.throttle * 100).toFixed(0)}%`,
			speed: velocity.speed,
			// The floor strip's own words, so the console and the floor cannot
			// describe the same two facts differently.
			assist: floorCellValue(this.floorCells(), "ASSIST"),
			legalStatus: this.legalStanding().toUpperCase(),
			charge: floorCellValue(this.floorCells(), "CHARGE"),
			// #324's full duel detail, only while the glass shows the duel row.
			duel: this.duelRowShown() ? duelConsoleReadout(this.condition) : null,
			// #364: what the scan channel has recorded about what is selected.
			scan: this.scanConsoleRow(this.scanReadout(target)),
			// The Signals rail's HAILS value: who is transmitting. The label has
			// been a static word since `live-cockpit.ts` authored it, and #396
			// made it carry something for the first time.
			hails: this.hailRailValue(),
			// #324 part d: the raider lifecycle on the Communications console,
			// derived from world state, newest first.
			// Derived only while that console's tab is open (sage #330).
			raiderLog:
				this.leftTab === "Communications"
					? newestFirst<LogEntry>([
							...raiderLog(
								this.commerceWorld.galaxies[this.world.system.record.galaxy],
								this.world.system.record.index,
								this.world.system.record.government,
								this.world.gameTime,
							),
							// #43: the relay's lifecycle in the same log, same derivation.
							// An inactive relay is absent, log included — a save from the
							// prototype can hold rows for one, and they stay unread (#351).
							// #351: and its tender's arrival and kill beside it.
							...this.relayLogLines(),
							...shipmentRelayLogLines(
								this.commerceWorld,
								this.world.system.record.galaxy,
								this.world.system.record.index,
							),
							// #396: the struck carrier's hail. Not a derivation, and
							// the one line here that is not — see `this.hails`.
							...this.hails.map((h) => h.line),
							// #457: the charge for sustained fire, in the law's voice. The
							// second line here that is not a derivation, and its own
							// store for the reason `this.charges` gives. The log is the
							// record and never the voice — it is read by turning away
							// from the glass — so the sentence the pilot was shown at
							// the frame it landed is still here after it has faded.
							...this.charges,
							...this.rungHintLog,
							// #408: station control's lines to a guided pilot.
							...this.firstDayLog,
							// Node #704: what the last death took.
							...(this.wakeLog ? [this.wakeLog] : []),
						])
							.slice(0, 6)
							.map(formatRaiderLogLine)
					: [],
			relay: this.relayCue(),
			wreck: this.wreckCue(),
			tuning: this.tuningSummary(),
			requests,
			stationConsole: this.stationConsoleState(dockContext),
			firstDay: this.firstDayPanel(firstDayFacts),
			launchHold: this.launchHold
				? {
						refusal: this.launchHold.refusal,
						waitS: this.launchHoldWaitS(this.launchHold.stationId),
					}
				: null,
		});
	}

	/**
	 * The forward console is a view of the docked station, not a second market.
	 *
	 * `station-console.ts` owns every commodity/equipment rule; this method only
	 * joins the live dock session to the station record and world clock. Market
	 * Deficits come from the current galaxy's persistent envelope, and commander
	 * state comes from the one Game instance that can apply an accepted action.
	 */
	/**
	 * `hold` is a parameter so one cockpit update scans the cargo map and the
	 * accepted jobs **once** — the Hold page (#445) and this board's Deliver
	 * control (#446) read the same object. The default keeps the other caller,
	 * `actOnRequest`, honest without threading it through.
	 */
	private requestsView(
		context = this.dockedStationContext(),
		hold = holdSummary(this.commander, this.requests, this.commerceWorld),
	): RequestsView {
		if (context) {
			// **Bound once per visit, not per frame.** A binder is pure, so a
			// board recomputed every frame would be identical and wasted —
			// `deliveryCandidates` regenerates the contents of every system
			// within a jump, so this is not a cheap call to repeat. The key is
			// the station, the requester's settled episodes and the console
			// revision that a till or a request action bumps — a trade moves
			// the deficit a procurement binder reads. The **candidates** are
			// cached on the place alone, because a trade cannot move them and
			// regenerating a neighbourhood per click is what that would cost.
			// The clock is deliberately in neither: a board that re-bound every
			// minute would be the reroll §1 forbids. (The Bounty target in the
			// key is a world fact the clock can move; see below.)
			const settled = settledAt(this.requests, {
				galaxyIndex: context.galaxyIndex,
				carrierKey: context.stationKey,
			});
			// `stationConsoleRevision` is in the key because a **market**
			// transaction at this same dock moves the deficit a procurement
			// binder reads, and the till bumps that counter. Without it a pilot
			// who bought the shelf out while docked kept reading the old board.
			// **The Bounty target is world state, so it is in the key** (#508).
			// The relay dies in flight and is replaced on the clock; a board
			// keyed without it kept posting a Bounty on a wreck to a pilot who
			// docked after the kill. So one thing on this board *does* move with
			// the clock: a repair completing while the pilot is docked posts a
			// Bounty mid-visit. That is procurement's argument rather than the
			// reroll §1 forbids — the offer's terms do not move, the world fact
			// that posts it does. The key reads it the cheap way — the plan
			// cached per system and the slot's condition — and the target is
			// derived only on a miss; `bountyTargetOf` asks the same two
			// questions in the same order.
			const relayKey = relaySlot(this.world.system.record.index).key;
			const relayLive =
				this.currentRelayPlan() !== null && this.slotOperational(relayKey);
			// Every post's settled count, from the record itself: a post added later
			// is in the key without an edit here (sage, #528 round 3).
			const settledKey = Object.entries(settled)
				.sort(([a], [b]) => (a < b ? -1 : 1))
				.map(([post, n]) => `${post}=${n}`)
				.join(",");
			const salvageKey = salvageBoardKey(
				this.commerceWorld,
				this.world.system,
				this.world.gameTime,
			);
			const key = `${context.galaxyIndex}:${context.stationKey}:${settledKey}:${relayLive ? relayKey : "-"}:${this.stationConsoleRevision}:${salvageKey}`;
			if (key !== this.requestOffersCacheKey) {
				const salvageTargets = salvageTargetsOf(
					this.commerceWorld,
					this.world.system,
					this.world.gameTime,
				);
				const bountyTarget = bountyTargetOf(
					this.world.system.record,
					this.world.system.contents,
					context.envelope,
					this.world.gameTime,
				);
				// **Keyed on the system, not the station.** Two stations of one
				// system differ only by which poster is excluded, and that is a
				// filter rather than a regeneration — keying on the station made
				// the second dock in a system pay for the whole neighbourhood
				// again, inside a cockpit update.
				// The range is in the key: the neighbourhood is the flown hull's
				// reach (#554), and a restore can replace the hull.
				const place = `${context.galaxyIndex}:${this.world.system.record.index}:${this.jumpRangeLy}`;
				if (place !== this.requestDestinationsKey) {
					this.requestDestinations = deliveryCandidates(
						this.world.galaxy.systems,
						this.world.system.record,
						(record) => generateContents(record),
						// No poster to exclude at this level; the filter below is
						// what removes whichever station is posting.
						NO_EXCLUDED_STATION,
						this.jumpRangeLy,
					);
					this.requestDestinationsKey = place;
				}
				this.requestOffersCache = bindJobs({
					galaxyIndex: context.galaxyIndex,
					system: this.world.system.record,
					station: context.station,
					destinations: this.requestDestinations.filter(
						(candidate) =>
							this.stationKey(candidate.station) !== context.stationKey ||
							candidate.system.index !== this.world.system.record.index,
					),
					deficits: context.envelope.deficits,
					gameTimeMin: context.gameTimeMin,
					settled,
					bountyTarget,
					salvageTargets,
					holdT: hold.capacityT,
				});
				this.requestOffersCacheKey = key;
			}
		}
		const arcOffers = context
			? this.arcStepOffers(context, hold.capacityT)
			: [];
		// Which pursuit each bound step belongs to (node #1392): the Board names
		// it on the row, and the arc record still holds the lead it was bound
		// from.
		const arcOfferQuestions: Record<string, string> = {};
		for (const bound of arcOffers) {
			const question = this.requests.arcsById[bound.arcId]?.question;
			if (question) arcOfferQuestions[bound.offer.id] = question;
		}
		let offers: JobOffer[] = context ? this.requestOffersCache : [];
		if (arcOffers.length > 0) {
			if (this.arcMergedFrom !== offers || this.arcMergedWith !== arcOffers) {
				const ids = new Set(arcOffers.map((a) => a.offer.id));
				this.arcMerged = [
					...offers.filter((o) => !ids.has(o.id)),
					...arcOffers.map((a) => a.offer),
				];
				this.arcMergedFrom = offers;
				this.arcMergedWith = arcOffers;
			}
			offers = this.arcMerged;
		}
		return {
			state: this.requests,
			offers,
			arcOffers: arcOfferQuestions,
			shipments: this.currentShipmentReports(),
			handoffs: shipmentHandoffs(
				this.commerceWorld,
				this.shipmentHandovers.saving ? null : this.shipmentPort(),
				this.world.gameTime,
				this.passagePilot(),
			),
			selectedId: this.requestSelectedId,
			message: this.requestMessage,
			revision: this.requestRevision,
			now: this.world.gameTime,
			// #443's projection (#446). The other readers landed there and in
			// #445: `stationConsoleState` builds one for the hold line and the
			// till's `cargo-full` sentence, and the right console's Hold page
			// draws it. Not a commerce input of the kind #411's round 2
			// stripped — it is the hold, which is the one thing a Deliver
			// button has to know about the pilot.
			hold,
			docked: context
				? { galaxyIndex: context.galaxyIndex, carrierKey: context.stationKey }
				: null,
			equipment: equipmentNames(this.commander.loadout),
			stationName: (ref) => {
				const away = ref.galaxyIndex !== this.world.galaxy.index;
				const galaxy = away
					? generateGalaxy(this.world.seed, ref.galaxyIndex)
					: this.world.galaxy;
				const record = galaxy.systems[systemIndexOfKey(ref.carrierKey)];
				if (!record) return null;
				const local = localCarrierIdOfKey(ref.carrierKey);
				const name = generateContents(record).stations.find(
					(st) => st.localCarrierId === local,
				)?.name;
				if (!name) return null;
				return away ? `${name} in galaxy ${ref.galaxyIndex}` : name;
			},
		};
	}

	/**
	 * The pilot's Holdings (#626), read off the four fields that hold them.
	 *
	 * The fields stay on `Game` (#437: one save schema), so this is a fresh
	 * object each call: compare an outcome against the one it was given, never
	 * against a second read.
	 */
	private holdings(): Holdings {
		return {
			commander: this.commander,
			requests: this.requests,
			ladders: this.ladders,
			ladderPending: this.ladderPending,
		};
	}

	/** Takes a hold event's outcome: the four fields, the world it wrote and
	 *  its signals, through the one adopt point. */
	private adoptHoldings(outcome: HoldOutcome): void {
		this.adopt(outcome.kind, outcome, outcome.signals);
	}

	/**
	 * Takes a world write made outside Holdings — the law's offence and its
	 * lazy clear — through the same adopt point, so it saves exactly when it
	 * changed the world. Hand it a `world-state.ts` writer's result, or
	 * `chargeOffence`'s world bound in the same method (#633):
	 * `tests/world-state-wiring.test.ts` reads every call's argument.
	 */
	private adoptWorld(world: WorldState): void {
		this.adopt("world", { holdings: this.holdings(), world }, null);
	}

	/**
	 * **The one adopt point** (#626 D4, #631). It writes the five fields, then
	 * applies what `adoptEffects` derives from which references changed — the
	 * save, the two revisions, the repaint — and the outcome's closed set of
	 * signals. No site pairs any of them by hand, so an event added later saves
	 * because it changed something rather than because its author remembered.
	 *
	 * The order is the one the sites had: the fields, the press's sentence and
	 * the delivered hull before anything that reads them, the bumps, the
	 * readied cue, the dirty mark, and the repaint last.
	 */
	private adopt(
		cause: AdoptCause,
		next: Adopted,
		signals: HoldSignals | null,
	): void {
		const laddersWere = this.ladders;
		const effects = adoptEffects(
			cause,
			{ holdings: this.holdings(), world: this.commerceWorld },
			next,
		);
		const refit =
			cause !== "ammunition" &&
			(this.commander.loadout !== next.holdings.commander.loadout ||
				this.commander.hull !== next.holdings.commander.hull);
		if (refit) {
			this.armedFireGroup.reset();
		}
		this.commander = next.holdings.commander;
		this.requests = next.holdings.requests;
		this.ladders = next.holdings.ladders;
		this.ladderPending = next.holdings.ladderPending;
		this.commerceWorld = next.world;
		this.markRungs(laddersWere);
		// A Requests press always prints its sentence, accepted or refused, and
		// an empty one clears the last; every other event leaves the board's
		// last sentence standing, as it always did.
		if (cause === "settlement" || cause === "shipment")
			this.requestMessage = signals?.message ?? "";
		else if (cause === "dock" && signals?.message)
			this.requestMessage = signals.message;
		if (signals?.hullChanged) this.receiveHull(signals.hullChanged);
		// A refit at a dock moves the bank the ship launches with (#925). A hull
		// delivered now already took a whole condition. One waiting for the
		// launch is not flown yet: the flown ship keeps the bank it has until
		// `setFlownHull` gives the new hull a whole condition.
		if (refit && this.commander.hull === this.flownHull) {
			this.condition = refitCondition(this.condition, this.flownCapacity());
			this.fitShipExterior(this.shipMesh);
		}
		if (effects.consoleRevision) this.stationConsoleRevision += 1;
		if (effects.requestRevision) this.requestRevision += 1;
		// A request is ready to report: nothing else says so (#546).
		if (signals?.readied) this.consoleNotify("good");
		if (signals?.raiderCash) {
			const text = `+${signals.raiderCash.earnedCr} Cr raider kill pay — ${signals.raiderCash.pendingCr} Cr pending until you dock`;
			this.leg.scoop = {
				text,
				left: SCOOP_NOTICE_S,
				accepted: true,
				canisterId: null,
			};
		}
		if (effects.save) this.saveDirty();
		if (effects.redraw) this.updateCockpit();
	}

	private arcPlay(station: Station, holdT: number): ArcPlay {
		const record = this.world.system.record;
		const galaxyIndex = record.galaxy;
		const envelope = this.commerceWorld.galaxies[galaxyIndex];
		const contentsOf = (r: SystemRecord): SystemContents => {
			let c = this.arcContents.get(r.seed);
			if (!c) {
				c = generateContents(r);
				this.arcContents.set(r.seed, c);
			}
			return c;
		};
		const world: ArcWorld = {
			galaxyIndex,
			systems: this.world.galaxy.systems,
			contentsOf,
			deficits: envelope.deficits,
			gameTimeMin: this.world.gameTime / 60,
			maxJump: this.jumpRangeLy,
			holdT,
			bountyTargetOf: (r) =>
				bountyTargetOf(r, contentsOf(r), envelope, this.world.gameTime),
			settledAt: (key) =>
				settledAt(this.requests, {
					galaxyIndex,
					carrierKey: key,
				}),
		};
		return { world, site: { record, station } };
	}

	private arcStepOffers(
		context: NonNullable<ReturnType<Game["dockedStationContext"]>>,
		holdT: number,
	): ArcStepOffer[] {
		const leads = leadsAt(
			this.requests,
			this.world.galaxy.index,
			context.stationKey,
		).map(([id, arc]) => `${id}@${arc.current.observedAt}`);
		if (leads.length === 0) return [];
		const key = `${context.stationKey}|${leads.join(",")}`;
		if (key !== this.arcOffersKey) {
			const play = this.arcPlay(context.station, holdT);
			this.arcOffersCache = arcsOnDock(
				this.requests,
				play.world,
				play.site,
				this.world.gameTime,
			).offers;
			this.arcOffersKey = key;
		}
		return this.arcOffersCache;
	}

	private passagePilot(): PassagePilot {
		return {
			freeT: holdSummary(this.commander, this.requests, this.commerceWorld)
				.freeT,
			jumpRangeLy: this.jumpRangeLy,
		};
	}

	/** Whether the board did what was asked: the press's sound reads it (#546). */
	private actOnRequest(action: string, id: string): boolean {
		this.advanceShipmentClock();
		if (action.startsWith("handoff-")) {
			const item = action.slice("handoff-".length) as ShipmentStep;
			const port = this.shipmentPort();
			if (!port || this.shipmentHandovers.saving) return false;
			const offered = shipmentHandoffs(
				this.commerceWorld,
				port,
				this.world.gameTime,
				this.passagePilot(),
			)
				.flatMap((h) => h.actions)
				.find((a) => a.incidentId === id && a.item === item);
			if (!offered) return false;
			void this.commitShipmentHandover({
				galaxy: offered.galaxy,
				incidentId: id,
				item,
				port,
			});
			return true;
		}
		if (action.startsWith("shipment-")) {
			const career = action.slice("shipment-".length) as Ladder;
			const input = this.shipmentInput();
			if (!investigateShipment(input, career, id)) return false;
			const selected = this.shipmentSelections.get(id) ?? [];
			this.shipmentSelections.set(id, [...new Set([...selected, career])]);
			this.updateCockpit();
			return true;
		}
		const context = this.dockedStationContext();
		const view = this.requestsView(context);
		if (action === "details") {
			// The board's own state (#626 D5), not a hold event: it repaints
			// itself.
			if (
				!view.offers.some((o) => o.id === id) &&
				!this.requests.byId[id] &&
				!this.requests.leadsById[id]
			)
				return false;
			this.requestSelectedId = id;
			this.requestMessage = "";
			this.requestRevision += 1;
			this.updateCockpit();
			return true;
		}
		// The board is this method's (#626 D5): the event carries the offer the
		// press acted on, and the module judges it against the hold. The adopt
		// point prints the sentence, accepted or refused, and derives the rest
		// (#631): an accepted press saves and bumps the console revision the
		// board's cache key reads — a settled job changes what this requester
		// posts next.
		const before = this.holdings();
		const outcome = applyHoldEvent(before, this.commerceWorld, {
			kind: "settlement",
			action,
			id,
			offer: view.offers.find((o) => o.id === id) ?? null,
			arc:
				context && action === "report"
					? this.arcPlay(context.station, view.hold?.capacityT ?? 0)
					: undefined,
			arcStepFor:
				context && action === "accept"
					? this.arcStepOffers(context, view.hold?.capacityT ?? 0).find(
							(a) => a.offer.id === id,
						)?.arcId
					: undefined,
			salvagePosting: context
				? { system: this.world.system.record, station: context.station }
				: undefined,
			docked: view.docked,
			standing: this.legalStanding(),
			galaxyIndex: this.world.system.record.galaxy,
			at: this.world.gameTime,
		});
		this.adoptHoldings(outcome);
		return outcome.holdings !== before;
	}

	/**
	 * What the docked station pays for one unit of each good it trades (#445).
	 *
	 * The **bid**, which is what a sale is paid — not the ask the BUY column
	 * shows. Read off the console's own priced rows, so the Hold page and the
	 * Market tab cannot quote different figures for the same good, and `null`
	 * away from a station rather than a figure from wherever the ship last was.
	 */
	private holdBids(context = this.dockedStationContext()): HoldBids {
		const screen = this.stationConsoleState(context);
		if (!screen) {
			this.holdBidsCacheKey = null;
			this.holdBidsCache = null;
			return null;
		}
		// **Memoised on the console's own key**, which is the one the priced
		// rows were built under. Without it the frame loop allocated a Map and
		// seventeen entries on every cockpit update whether or not the page was
		// open, to read back a table that had not moved.
		// The console's key carries the station, tab and revision. #321 bumps
		// that revision for visible clock-driven market changes and invalidates
		// the key for hidden changes, so bids use the current priced projection.
		//
		// **`undefined` is "never computed" and `null` is "not docked".** Both
		// fields started at `null`, so a screen built while the console's own
		// key was still null would have served a cached `null` for ever and
		// drawn dashes at a station.
		if (
			this.holdBidsCacheKey !== undefined &&
			this.holdBidsCacheKey === this.stationConsoleCacheKey
		)
			return this.holdBidsCache;
		const bids = new Map<string, number>();
		// `sellCr` alone: `stationMarketScreen` sets it **iff** the row is
		// listed, so the `listed` half was a second reading of the same fact —
		// and a good this station does not list cannot be sold here anyway,
		// because `transactAtStation` refuses it as `commodity-unavailable`.
		for (const row of screen.market)
			if (row.sellCr !== undefined) bids.set(row.commodity.name, row.sellCr);
		this.holdBidsCacheKey = this.stationConsoleCacheKey;
		this.holdBidsCache = bids;
		return bids;
	}

	private stationConsoleState(context = this.dockedStationContext()) {
		if (!context) {
			this.stationConsoleCache = null;
			this.stationConsoleCacheKey = null;
			this.stationConsoleCacheStationId = null;
			this.stationConsoleMarketSampleS = null;
			return null;
		}
		const { station, market, envelope, stationKey, economy, gameTimeMin } =
			context;
		const services = this.consoleInput(context).services;
		const serviceKey = services
			? `${stationKey}|${JSON.stringify(services)}`
			: "";
		if (this.stationServicesKey !== serviceKey) {
			this.stationServicesKey = serviceKey;
			this.stationConsoleRevision++;
		}
		const serviceStatus = stationServiceStatus(
			services,
			this.stationConsoleMessage,
		);
		this.stationConsoleMessage = serviceStatus.message;
		// One projection for the whole console (#443) — see the key below for
		// why it is built before the memo is consulted. Built first now because
		// the market's HELD column reads it too.
		const hold = holdSummary(this.commander, this.requests, this.commerceWorld);
		const readMarket = () =>
			stationMarketScreen({
				station: market,
				economy,
				gameTimeMin,
				deficitOf: (goodName) =>
					readDeficit(envelope.deficits, stationKey, goodName, gameTimeMin),
				// The HELD column (#473 D10): the pilot's own lines off the hold
				// projection, so an entrusted lot stays in the hold line's
				// `t entrusted` clause — drawn on every tab, Market included — and
				// out of every row.
				cargo: pilotGoods(hold),
				// The flown hold, bay included — the same figure the transaction
				// uses (#182), read through `commanderHold` so the screen and till
				// agree about whether a Large Cargo Bay counts.
				holdT: commanderHold(
					this.commander,
					custodyTonnesAboard(this.requests, this.commerceWorld),
				).capacityT,
				displayTL: this.world.system.record.displayTL,
			});
		// Decay is continuous, but the shelf is whole and prices print to
		// tenths. Sample once per game second while docked. A changed value
		// always refreshes the market memo, but only redraws the cockpit while
		// the Market or Hold values are visible. Redrawing the Requests tab on
		// a market tick detaches its focused keyboard control mid-action.
		// A trade has already bumped the revision and takes the ordinary path.
		const sampleS = Math.floor(this.world.gameTime);
		let freshMarket: ReturnType<typeof readMarket> | undefined;
		if (
			this.stationConsoleCache &&
			this.stationConsoleCache.revision === this.stationConsoleRevision &&
			this.stationConsoleCacheStationId === this.dock.stationId &&
			this.stationConsoleMarketSampleS !== sampleS
		) {
			freshMarket = readMarket();
			this.stationConsoleMarketSampleS = sampleS;
			if (marketDisplayChanged(this.stationConsoleCache.market, freshMarket)) {
				const marketVisible =
					this.headLook === "forward" && this.stationConsoleTab === "Market";
				const holdVisible =
					this.headLook === "right" && this.rightTab === "Hold";
				if (marketVisible || holdVisible) this.stationConsoleRevision += 1;
				else {
					// The screen is hidden. Rebuild its cached rows for the next
					// visit without changing LiveCockpit's structural key; the bid
					// memo also needs the new quote even though its key is unchanged.
					this.stationConsoleCache = null;
					this.stationConsoleCacheKey = null;
					this.holdBidsCacheKey = undefined;
				}
			}
		}
		// One projection for the whole console (#443). The hold line, the
		// commander footer's sellable goods and `cargo-full`'s sentence all
		// read it, so the three cannot disagree about what is aboard.
		//
		// **Built before the key, because the key reads it.** The cached value
		// depends on `this.requests` now, and it did not before; keying on
		// `stationConsoleRevision` alone would have made this screen correct
		// only for as long as every verb that moves the journal remembered to
		// bump that counter. The key carries the projection's own content
		// instead, and the scan it costs is over the cargo map and the accepted
		// lots against seventeen priced market rows it saves.
		//
		// **This is the console's memo, not the cockpit's.** `LiveCockpit`'s
		// markup key still reads `stationConsole.revision` and the request
		// revision, so the *drawn* line depends on those counters even where
		// this one no longer does. The two together are why the hold line is
		// correct today; only the half in this file is self-keyed. (`hold` is
		// built at the top of this method.)
		// `pilotLines` would be wrong — these are every line, both owners — and
		// `manifest` would be worse: CONTEXT.md scopes that noun to what an
		// ordinary carrier carries on one voyage, and one canonical term with
		// two referents is how a vocabulary stops being one.
		const holdKey = hold.lines
			.map((line) => `${line.owner}:${line.goodName}:${line.amount}`)
			.join(",");
		// The rows read the rungs and the flown hull too: a dock banks rungs,
		// and a purchase changes the hull, and both must reprice the Shipyard.
		const rungs = this.rungs();
		const key = `${marketEpoch(market.phaseMin, context.gameTimeMin)}|${this.dock.stationId}|${this.commander.hull}|${Object.values(rungs).join("/")}|${this.stationConsoleTab}|${this.stationConsoleRevision}|${this.stationConsoleMessage ?? ""}|${hold.usedT}/${hold.capacityT}|${holdKey}|${this.refinery.key}`;
		if (this.stationConsoleCacheKey === key) return this.stationConsoleCache;
		this.stationConsoleCacheKey = key;
		this.stationConsoleCacheStationId = this.dock.stationId;
		this.stationConsoleMarketSampleS = sampleS;
		this.stationConsoleCache = {
			outfitting:
				this.stationConsoleTab === "Equipment"
					? outfittingScreen(
							this.consoleInput(context),
							this.outfittingSlot,
							this.outfittingCandidate,
						)
					: undefined,
			label: this.nameOfStation(station.id),
			tab:
				(this.stationConsoleTab === "Shipyard" && market.type !== "shipyard") ||
				(this.stationConsoleTab === "Refinery" && market.type !== "refinery")
					? "Market"
					: this.stationConsoleTab,
			market: freshMarket ?? readMarket(),
			equipment: stationEquipmentScreen({
				hull: this.commander.hull,
				loadout: this.commander.loadout,
				type: market.type,
				displayTL: this.world.system.record.displayTL,
				rungs: this.rungs(),
			}),
			// #556 D1, D8: the Shipyard tab, at shipyards and nowhere else.
			shipyard:
				market.type === "shipyard"
					? {
							flown: this.commander.hull,
							offers: shipyardScreen(this.consoleInput(context)),
						}
					: null,
			credits: this.commander.credits,
			hold,
			refinery: this.refinery.console(context, services),
			message: this.stationConsoleMessage,
			serviceNotice: serviceStatus.notice,
			// The pilot's own goods, off the same projection rather than off
			// `commander.cargo` a second time. The footer lists what can be
			// sold; the hold line above it says what the ship is carrying, and
			// an entrusted lot is in one and not the other.
			cargo: hold.lines
				.filter((line) => line.owner === "pilot")
				.map((line) => `${line.goodName} ${line.amount}`),
			ownedEquipment: equipmentNames(this.commander.loadout),
			recoveredFittings: (this.commander.recoveredFittings ?? []).map(
				(item, index) => ({
					...item,
					index,
					priceCr: fittingSaleValue(item),
					locked: gateRefusal(item.id, this.rungs()),
					owned:
						fitted(this.commander.loadout, item.id) &&
						(!repeatableEquipment(item.id) ||
							!freeSlot(
								this.commander.loadout,
								this.commander.hull,
								recoveredModule(item, this.commander.hull),
							)),
				}),
			),
			fuelLy: this.commander.fuelLy,
			fuelCapacityLy: this.fuelCapacityLy,
			revision: this.stationConsoleRevision,
		};
		return this.stationConsoleCache;
	}

	private rungNotice: RungNotice | null = null;
	private rungMarks: RungMarks = {};
	private rungHinted: HintedRungs = {};
	private readonly rungHintLog: LogEntry[] = [];

	private markRungs(was: LadderRecord): void {
		const notice = rungNotice(was, this.ladders);
		if (notice) {
			this.rungNotice = notice;
			this.rungMarks = markSteps(this.rungMarks, notice.steps);
			if (VOICE_ARMS.comms)
				void sayLines(this.audio, rungSpokenLines(notice)).then(() =>
					prepareMachineLines(this.nextRatingLines()),
				);
		}
		const { hints, hinted } = pendingHints(
			this.rungHinted,
			this.ladders,
			this.ladderPending,
		);
		this.rungHinted = hinted;
		if (hints.length === 0) return;
		for (const { ladder, rung } of hints)
			this.rungHintLog.push({
				at: this.world.gameTime,
				text: pendingHintText(ladder, rung),
			});
		this.sayComms("ratingPending");
		if (VOICE_ARMS.comms)
			void prepareMachineLines(
				hints.map(({ ladder, rung }) => ratingLineId(ladder, rung)),
			);
	}

	private nextRatingLines() {
		const rungs = this.rungs();
		return LADDERS.filter((l) => rungs[l] < TOP_RUNG).map((l) =>
			ratingLineId(l, rungs[l] + 1),
		);
	}

	private dismissRungNotice(): boolean {
		if (!this.rungNotice || this.dock.phase !== "docked") return false;
		this.rungNotice = null;
		return true;
	}

	private commanderPageKey = "";
	private commanderPageView: LadderView | null = null;

	/**
	 * The Commander page's view, rebuilt only when a figure it prints changes:
	 * the cockpit state is built every frame, and the page is one tab of six.
	 */
	private commanderPage(): LadderView {
		this.rungMarks = viewMarks(
			this.rungMarks,
			this.view === "cockpit" &&
				this.headLook === "right" &&
				this.rightTab === "Commander",
		);
		const key = `${ladderInputKey(this.ladders, this.ladderPending)}|${JSON.stringify(this.rungMarks)}`;
		if (key !== this.commanderPageKey || !this.commanderPageView) {
			this.commanderPageKey = key;
			this.commanderPageView = ladderView(
				this.ladders,
				this.ladderPending,
				this.rungMarks,
			);
		}
		return this.commanderPageView;
	}

	/** The pilot's three rungs, off the banked record. */
	rungs(): Rungs {
		return rungsOf(this.ladders);
	}

	/**
	 * Banks the pending credit and the station's first-dock kind (#183 D7), and
	 * records the capstone if this dock reached it (D8).
	 */
	private bankLadders(station: CarrierKey, id: string): void {
		this.adoptHoldings(
			applyHoldEvent(this.holdings(), this.commerceWorld, {
				kind: "dock",
				arc: this.arcPlay(
					stationOf(this.world.system, id),
					holdSummary(this.commander, this.requests, this.commerceWorld)
						.capacityT,
				),
				galaxyIndex: this.world.system.record.galaxy,
				station,
				at: this.world.gameTime,
			}),
		);
	}

	/**
	 * The player half of a save, read **at the moment a write fires** (#89 D5).
	 *
	 * Every field here is renderer session state with no other typed home,
	 * which is what #90 was asked to fix: the galaxy and system indices, the
	 * station the ship is parked in, the cruise reserve, the permadeath flag,
	 * and — the one #89 could not have listed, because it decided a cadence and
	 * not a load path — where the ship actually is.
	 */
	commanderRecord(): CommanderRecord {
		const base = newCommanderRecord(this.commander.hull);
		// **Every phase that is not `flying`**, not just `docked`. A record
		// written during an arrival or a launch has the ship on rails inside a
		// station's geometry, and `dockedAt` is what routes the load to the
		// arrival point instead of to `flight.pos` — which on a launch is the
		// berth pose, *inside the hull*. Reading `docked` alone put both of
		// those cases on the in-flight arm.
		const station =
			this.dock.phase !== "flying" && this.dock.stationId
				? stationOf(this.world.system, this.dock.stationId)
				: null;
		return {
			...base,
			state: this.commander,
			requests: this.requests,
			sweepReadings: this.sweepReadings,
			txSeq: this.txSeq,
			galaxyIndex: this.world.system.record.galaxy,
			systemIndex: this.world.system.record.index,
			dockedAt: station ? this.stationKey(station) : null,
			chargeAu: this.chargeAu,
			permadeath: this.permadeath,
			firstDay: this.firstDay,
			scoopNotice: this.scoopNotice,
			musicFirsts: this.musicFirsts,
			// The record with its basis brought into line with the hold. **A
			// guard, not a known path**: today the one non-sale removal is a job
			// hand-over, which reconciles as it settles.
			// The parser refuses a basis covering more than is aboard, so a later
			// path that forgets — `combat-model.md` §4's confiscation is specified
			// and not built — would otherwise make a written save unloadable.
			ladders: {
				...this.ladders,
				basis: reconcileBasis(this.ladders.basis, this.commander.cargo),
			},
			flight: {
				pos: [
					this.world.ship.pos.x,
					this.world.ship.pos.y,
					this.world.ship.pos.z,
				],
				vel: [
					this.world.ship.vel.x,
					this.world.ship.vel.y,
					this.world.ship.vel.z,
				],
				orientation: [
					this.orientation.x,
					this.orientation.y,
					this.orientation.z,
					this.orientation.w,
				],
				regime: this.leg.regime,
				throttle: this.leg.throttle,
				rates: [this.leg.rates.pitch, this.leg.rates.yaw, this.leg.rates.roll],
			},
		};
	}

	/**
	 * #89's D7, at the one moment it can be chosen.
	 *
	 * **It refuses on a loaded commander**, because a flag that can be flipped
	 * later is a setting and not a choice — and the one thing D7 does promise is
	 * that the flag was written at creation.
	 */
	choosePermadeath(): void {
		if (this.commerceWorld.gameTime > 0)
			throw new Error("permadeath is chosen at new game, not later");
		this.permadeath = true;
		this.saveDirty();
	}

	/** #408 D4, at the one moment it can be chosen — `choosePermadeath`'s rule,
	 *  for its reason. */
	chooseFirstDay(choice: FirstDayChoice): void {
		if (this.commerceWorld.gameTime > 0)
			throw new Error("the first day is chosen at new game, not later");
		this.firstDay = choice;
		this.saveDirty();
	}

	/** Local no-save station study; real flight state and ordinary docking rules. */
	startIndustrialTrial() {
		if (this.saveStore || this.dockPhase !== "flying") return;
		const station = this.world.system.contents.stations.find(
			(s) => s.type === "trade" && s.formId === "a",
		);
		if (station) {
			const body = this.world.system.byId.get(station.id)!;
			const snap = this.dockingSnapshot(station.id)!;
			const distance = snap.planeKm + 1.8;
			this.world.ship.pos = v3(
				body.pos.x + snap.axis.x * distance,
				body.pos.y + snap.axis.y * distance,
				body.pos.z + snap.axis.z * distance,
			);
			this.world.ship.vel = this.stationVelocity(station.id);
			markShipPlaced(this.world);
			this.targetId = station.id;
			this.setThrottle(0);
			this.setAttitude(
				v3(-snap.axis.x, -snap.axis.y, -snap.axis.z),
				snap.basis.up,
			);
		}
	}

	/**
	 * #408 D1: a guided new game starts in a berth at its start system's trade
	 * station. **Since #535 this placement is #530 D6's fallback**: the guided
	 * start is the opening's real flight (`beginOpening`), and this runs only
	 * when that flight cannot dock, from wherever it stopped.
	 *
	 * **Through the docking protocol, never around it** (#9, #147). The ship is
	 * set on the station's aperture axis, co-moving, outside the computer's
	 * standoff; it asks for clearance like any pilot, the docking computer flies
	 * the run-in, and the arrival traversal is skipped as a pilot's Enter skips
	 * it. The berth is whatever the live allocator grants, with Traffic running.
	 * So the dock is an ordinary dock, and its flush writes `lastDocked` — which
	 * is why this runs after the store attaches, and what gives a guided pilot a
	 * checkpoint before their first flight.
	 *
	 * The computer is engaged by setting the flag rather than through
	 * `toggleDockingComputer`, because a new ship has none (`hasDockingComputer`,
	 * #408): this is the station bringing the ship in before the clock runs, not
	 * the pilot flying. The pilot's own first dock is by hand.
	 *
	 * Sub-stepped in sim, so the clock starts at the dock rather than at zero;
	 * `probe-first-day` prints how long the run-in took.
	 *
	 * Returns `false` when it cannot dock, and then **puts back what it moved**:
	 * the ship at the arrival point it was placed from, at rest, facing as it
	 * was, with nothing selected and the computer off. So a failed guided start
	 * is a free one's start with the clock moved on, not a ship parked beside a
	 * station under an autopilot the pilot does not own (sage, #528 round 2).
	 */

	startDockedAtHome(): boolean {
		const id = this.world.system.contents.stations.find(
			(s) => s.type === "trade",
		)?.id;
		if (!id) return false;
		const from = {
			pos: { ...this.world.ship.pos },
			vel: { ...this.world.ship.vel },
			orientation: this.orientation.clone(),
			targetId: this.targetId,
		};
		return this.dockByProtocol(id, () => {
			// An unused grant ends the way its expiry ends it (`docking.ts`): back
			// to none, and the berth it reserved released, so a failed start does
			// not hold a berth for a ship that went back to the arrival point.
			this.world.ship.pos = v3(from.pos.x, from.pos.y, from.pos.z);
			this.world.ship.vel = v3(from.vel.x, from.vel.y, from.vel.z);
			markShipPlaced(this.world);
			this.orientation.copy(from.orientation);
			this.targetId = from.targetId;
			return false;
		});
	}

	/**
	 * **Docked restore** (node #658, building #293's decisions): a save taken
	 * docked loads back into the station, by the docking protocol.
	 *
	 * **D2**: a failed re-dock leaves the ship **beside the station** — on the
	 * axis outside the standoff, co-moving, grant released, computer off — not
	 * at the arrival point. If the station is absent (generator change), the
	 * ship stays at its saved position in flight.
	 *
	 * **D3**: the clock moves on by the run-in. Printed.
	 *
	 * **D4**: any free berth; no schema change.
	 *
	 * Called after the store attaches, so the dock flush inside the sub-stepped
	 * loop writes `lastDocked`. A death restore (#654) goes through the same
	 * load arm: after a death the pilot wakes in a berth.
	 */
	restoreDockedAt(key: CarrierKey): boolean {
		const localId = localCarrierIdOfKey(key);
		const station = this.world.system.contents.stations.find(
			(s) => s.localCarrierId === localId,
		);
		if (!station) return false;
		const id = station.id;
		const t0 = this.world.gameTime;
		this.restoringDocked = true;
		let ok: boolean;
		try {
			ok = this.dockByProtocol(id, () => {
				// D2: a failed re-dock is not undone — the ship stays beside the
				// station, not at the arrival point.
				return false;
			});
		} finally {
			this.restoringDocked = false;
		}
		// D3: the clock moved on by the run-in.
		const elapsed = this.world.gameTime - t0;
		console.log(
			`docked restore: ${elapsed.toFixed(1)} s run-in at ${station.name} (${id})`,
		);
		return ok;
	}

	/**
	 * What the death took, said once where the pilot wakes (#660, node #704):
	 * the docked console's message line, which the next tab press, launch or
	 * trade retires, and the Communications log, which keeps it for the
	 * session. Cockpit-only (#460's Constraint): both are glass the cockpit
	 * already has. A wake beside a station that refused the docked restore —
	 * a Wanted pilot whose launch station will not take them — is on the log
	 * alone, since there is no console to say it on.
	 */
	sayScoopNotice(): void {
		if (
			!this.scoopNotice ||
			this.restoringDocked ||
			this.dockPhase !== "docked" ||
			this.stationConsoleMessage !== null
		)
			return;
		this.scoopNotice = false;
		this.stationConsoleMessage = NO_SCOOP_DOCK_NOTICE;
		this.updateCockpit();
		this.saveDirty();
	}

	showWake(wake: DeathWake): void {
		const text = wakeText(wake);
		this.wakeShown = wake;
		const station =
			this.dock.stationId !== null
				? stationOf(this.world.system, this.dock.stationId)
				: null;
		this.wakeLog = {
			at: this.world.gameTime,
			key: station ? this.stationKey(station) : ("" as CarrierKey),
			text,
		};
		if (this.dockPhase === "docked") {
			this.stationConsoleMessage = text;
			this.updateCockpit();
		}
		this.consoleNotify("bad");
	}

	/**
	 * Shared docking-protocol sequence used by both `startDockedAtHome` and
	 * `restoreDockedAt`: place the ship on the aperture axis outside the
	 * standoff, co-moving, request clearance, engage the docking computer,
	 * sub-step until docked, skip the traversal.
	 *
	 * `onFail` is called when the dock does not succeed (grant refused or
	 * sub-step loop timed out). The grant and computer are already released
	 * before it runs. Each caller defines what "failure" means for position:
	 * the guided start restores the arrival point; a docked restore leaves the
	 * ship beside the station (D2).
	 */
	private dockByProtocol(id: string, onFail: () => false): boolean {
		if (this.dock.phase !== "flying") return false;
		const body = this.world.system.byId.get(id);
		const snap = this.dockingSnapshot(id);
		if (!body || !snap) return false;
		const { axis } = this.poseOfStation(id);
		const rangeKm = snap.planeKm + FIRST_DAY_STANDOFF_KM;
		const giveUp = (): false => {
			const held = this.dockingStateOf(id);
			if (held.clearance.kind === "granted")
				this.dockingStates.set(
					id,
					releaseBerth({ ...held, clearance: { kind: "none" } }),
				);
			this.cancelComputerApproach();
			this.leg.throttle = 0;
			return onFail();
		};
		this.world.ship.pos = v3(
			body.pos.x + axis.x * rangeKm,
			body.pos.y + axis.y * rangeKm,
			body.pos.z + axis.z * rangeKm,
		);
		this.world.ship.vel = this.stationVelocity(id);
		markShipPlaced(this.world);
		this.orientation.setFromUnitVectors(
			new THREE.Vector3(0, 0, -1),
			new THREE.Vector3(-axis.x, -axis.y, -axis.z),
		);
		this.targetId = id;
		if (this.requestDockingClearance().state?.clearance.kind !== "granted")
			return giveUp();
		this.engageDockingComputer();
		const dt = 1 / 60;
		for (
			let i = 0;
			i < FIRST_DAY_DOCK_STEPS && this.dockPhase !== "docked";
			i++
		) {
			this.step(dt);
			// A pilot re-engages a computer that dropped out; so does this.
			if (this.dockPhase === "flying" && !this.dockingComputer.engaged) {
				if (!this.dockingSnapshot(id)?.grantLive)
					this.requestDockingClearance();
				this.engageDockingComputer();
			}
			if (this.dockPhase === "arriving") this.skipDockTraversal();
		}
		// Mid-traversal is on rails into the reserved berth: finish it.
		if (this.dockPhase === "arriving") this.skipDockTraversal();
		if (this.dockPhase === "docked") return true;
		// A launch or an arrival that did not end cannot be undone by moving the
		// ship; only a ship still flying goes back where it came from.
		return this.dockPhase === "flying" ? giveUp() : false;
	}

	/**
	 * **The opening** (#535, ratified by #530): a new game's first flight,
	 * flown by a script in the real sim and filmed from outside.
	 *
	 * `opening.ts` owns the script and the shots; this is the sim it drives.
	 * A guided opening flies the arrival, a burn, a cruise leg to the trade
	 * station and the station's run-in, and ends docked through a real
	 * clearance whose flush writes `lastDocked` (D1). A free one is the arrival
	 * and the fly-past, and ends in flight (D3).
	 *
	 * `watched` films it; otherwise it is skipped at once, which is the same
	 * script run to its end (D2) — what `?boot=direct` gets. While it runs the
	 * pilot's hands are off the ship and only the skip key answers
	 * (`openingActive`).
	 */
	beginOpening(
		kind: OpeningKind,
		watched: boolean,
		restoredRegime?: PilotFacts["regime"],
	): void {
		const tradeId = this.world.system.contents.stations.find(
			(s) => s.type === "trade",
		)?.id;
		if (kind === "guided" && !tradeId) {
			// Recorded as every other D6 path is (sage round 1 on #536).
			this.openingOutcome = "fallback";
			this.openingFallback();
			return;
		}
		this.openingStationId = tradeId ?? null;
		// A new game boots facing the trade station; the cruise tracks it.
		this.targetId = tradeId ?? this.targetId;
		this.opening = new OpeningRun(
			kind,
			restoredRegime
				? { ...this.openingSim.facts(), regime: restoredRegime }
				: undefined,
		);
		this.openingAnchor = null;
		if (watched) {
			// Filmed from outside: the chase view's frame — the hull drawn, no
			// cabin, no vignette — under the shot's own camera. The pilot's view
			// comes back at the end.
			this.openingPriorView = this.view;
			this.view = "chase";
			// Every trigger the skip has — keyboard and pad — and a click: the
			// mouse is always available (#370).
			this.openingOverlay ??= mountOpeningOverlay(
				() => boundNames(this.bindings, "dock.launch"),
				() => {
					if (this.openingActive) this.skipOpening();
				},
			);
			// The prologue first (the principal's seventh note): empty space, the
			// ship not drawn, the rift forming out of nothing. The arrival's own
			// look — the tunnel, the flash — starts on the cut to it
			// (`shotChanged`). Anchored now, before any frame, so a held frame and
			// a watched one push in to the same place.
			this.beginArrival();
			this.openingAnchor = anchorShot("forming", this.openingScene());
			return;
		}
		this.skipOpening();
	}

	/** The opening is running: the script flies, the pilot does not. */
	get openingActive(): boolean {
		return this.opening !== null && !this.opening.done;
	}

	/** #530 D2's one key: the rest of the same script, at once. */
	skipOpening(): void {
		const run = this.opening;
		if (!run) return;
		run.skip(this.openingSim);
		this.endOpening();
	}

	/**
	 * #530's phase handle: run the opening on to `shownS` seconds into `shot`
	 * and hold it there, clock and all, for a capture. `null` gives it back.
	 */
	holdOpening(shot: OpeningShot | null, shownS = 0): void {
		const run = this.opening;
		if (!run) throw new Error("no opening is running");
		if (shot === null) {
			run.release();
			this.holdWitchspace(null);
			return;
		}
		run.advanceTo(this.openingSim, shot, shownS);
		// The arrival's look runs on wall time and a hold has run none, so it is
		// held at the opening's own shown time since the cut to the arrival —
		// the time a watched run has had it on screen — and put away once that is
		// past the rift. The prologue draws its own rift and holds nothing.
		const sinceArrival = run.shownS - run.shownBy.forming;
		if (shot === "forming") this.holdWitchspace(null);
		else if (sinceArrival < WITCHSPACE.riftEndS)
			this.holdWitchspace(sinceArrival);
		else {
			this.holdWitchspace(null);
			this.witchspace = idleWitchspace();
			this.clearArrivalRift();
		}
	}

	/**
	 * The script's own shape, for a probe that walks it (#882): the shots this
	 * kind shows, in order, and the shown seconds one step of each advances. A probe stepping the
	 * opening must not restate any of it — CLAUDE.md's rule that a probe with its
	 * own copy of a constant goes falsely red when the module changes it, and
	 * #882's first seed sweep aimed by a `1 / 60` it typed itself, which on the
	 * 1.5x cruise shot sampled every second step while claiming to see every one.
	 */
	openingScript(): {
		kind: OpeningKind | null;
		shots: readonly OpeningShot[];
		stepS: Record<string, number>;
	} {
		const kind = this.opening?.kind ?? null;
		const shots = kind ? OPENING_SHOTS[kind] : [];
		const stepS: Record<string, number> = {};
		for (const shot of shots) stepS[shot] = openingStepS(shot);
		return { kind, shots, stepS };
	}

	/** What the opening is doing, for a probe to read by name. */
	openingReading() {
		const run = this.opening;
		return {
			active: this.openingActive,
			kind: run?.kind ?? null,
			leg: run?.pilot.leg ?? null,
			shot: run?.shot ?? null,
			held: run?.held ?? false,
			steps: run?.steps ?? 0,
			shownS: run?.shownS ?? 0,
			shownBy: run ? { ...run.shownBy } : null,
			lastOutcome: this.openingOutcome,
		};
	}

	/** How the last opening ended, kept after it is cleared. */
	openingOutcome: OpeningOutcome | null = null;
	/** The state the last opening ended in, taken before anything else runs. */
	openingEnd: {
		steps: number;
		gameTime: number;
		dock: string;
		pos: number[];
		vel: number[];
		orientation: number[];
		throttle: number;
		regime: string;
	} | null = null;
	private opening: OpeningRun | null = null;
	private openingStationId: string | null = null;
	/** The view the pilot had before a watched opening took the camera. */
	private openingPriorView: typeof this.view | null = null;
	private openingAnchor: ShotAnchor | null = null;
	private openingOverlay: OpeningOverlayHandle | null = null;

	/**
	 * The shot's camera this frame, or `null` when no opening is showing.
	 * Render-side only: `step` reads `cameraPos` for aim, and a sim that
	 * aimed from the film camera would fly differently watched (#530 D2).
	 */
	private openingCamera(): ShotCamera | null {
		const run = this.opening;
		if (!run || run.done || this.openingPriorView === null) return null;
		const shot = run.shot ?? this.openingAnchor?.shot ?? null;
		if (!shot) return null;
		const scene = this.openingScene();
		// The run anchors each shot on the step it starts (`shotChanged`); the
		// arrival starts before any step, so its first frame anchors it.
		if (this.openingAnchor?.shot !== shot)
			this.openingAnchor = anchorShot(shot, scene, this.openingAnchor);
		return shotCamera(this.openingAnchor, scene);
	}

	/** What a shot is framed from, read off the sim as it stands. */
	private openingScene(): ShotScene {
		const id = this.openingStationId;
		const body = id ? this.world.system.byId.get(id) : undefined;
		const snap = id ? this.dockingSnapshot(id) : null;
		const hostId = id ? stationHostIdOf(this.world.system, id) : null;
		const host = hostId ? this.world.system.byId.get(hostId) : undefined;
		return {
			ship: {
				pos: this.world.ship.pos,
				nose: this.nose(),
				up: this.shipUp(),
			},
			reachKm: HULL_REACH_KM[this.flownHull],
			starPos: this.starBody?.pos ?? ORIGIN,
			station:
				id && body && snap
					? {
							pos: body.pos,
							axis: this.poseOfStation(id).axis,
							planeKm: snap.planeKm,
						}
					: null,
			planet: host ? { pos: host.pos } : null,
			frameVel: this.assistFrame().vel,
			gameTime: this.world.gameTime,
		};
	}

	private readonly shotBasis = new THREE.Matrix4();
	private readonly shotEye = new THREE.Vector3();
	private readonly shotTarget = new THREE.Vector3();
	private readonly shotUp = new THREE.Vector3();
	private readonly shotQuat = new THREE.Quaternion();

	/** A camera at the origin looking along `cam.forward`. */
	private shotRotation(cam: ShotCamera): THREE.Quaternion {
		this.shotTarget.set(cam.forward.x, cam.forward.y, cam.forward.z);
		this.shotUp.set(cam.up.x, cam.up.y, cam.up.z);
		this.shotBasis.lookAt(
			this.shotEye.set(0, 0, 0),
			this.shotTarget,
			this.shotUp,
		);
		return this.shotQuat.setFromRotationMatrix(this.shotBasis);
	}

	/** The line under the shot on screen. */
	private openingLine(): string {
		const id = this.openingStationId;
		return openingCaption(
			this.opening?.shot ?? this.openingAnchor?.shot ?? null,
			{
				system: this.world.system.record.name,
				station: id ? this.nameOfStation(id) : null,
			},
		);
	}

	/** What each of the script's orders does, through the method a pilot's key
	 *  reaches. A table rather than a switch, so the orders' names are not read
	 *  as key comparisons by `tests/controls-catalogue.test.ts`. */
	private readonly openingOrders: Readonly<Record<PilotAction, () => void>> = {
		"throttle-burn": () => {
			this.leg.throttle = OPENING.burnThrottle;
		},
		"throttle-zero": () => {
			this.leg.throttle = 0;
		},
		"engage-cruise": () => this.engageCruise(),
		"request-clearance": () => {
			this.requestDockingClearance();
		},
		"engage-computer": () => {
			this.engageDockingComputer();
		},
		"skip-traversal": () => {
			this.skipDockTraversal();
		},
	};

	/** The sim, as `opening.ts` drives it. Every order goes through the same
	 *  method a pilot's key reaches, so the script flies nothing a pilot
	 *  could not — bar the computer, which is the station's (D7, #408 D1). */
	private readonly openingSim: OpeningSim = {
		facts: () => {
			const id = this.openingStationId;
			const body = id ? this.world.system.byId.get(id) : undefined;
			const stationKm = body
				? length(sub(body.pos, this.world.ship.pos))
				: Number.POSITIVE_INFINITY;
			return {
				regime: this.leg.regime,
				spooling: this.leg.spoolLeftS > 0,
				dockPhase: this.dock.phase,
				computerEngaged: this.dockingComputer.engaged,
				grantLive: id ? (this.dockingSnapshot(id)?.grantLive ?? false) : false,
				cruiseEtaS: this.leg.regime === "cruise" ? this.timeToTarget() : null,
				stationKm,
				inVicinity: stationKm <= VICINITY_KM,
				runIn: this.dockingComputer.phase === "run-in",
			};
		},
		apply: (action) => this.openingOrders[action](),
		step: (dt) => this.step(dt),
		// Framed from the sim on the step the shot starts, so a hold, a long
		// frame or a skip past it cannot move where the camera stands. Reads
		// only; a cut keeps the last anchor, and it lasts less than a frame.
		shotChanged: (shot) => {
			// The cut from the prologue: the exit plays from here, in a watched run
			// only — a skipped one draws nothing, and `endOpening` puts it away.
			if (shot === "arrival" && this.openingPriorView !== null)
				this.playArrival();
			if (shot)
				this.openingAnchor = anchorShot(
					shot,
					this.openingScene(),
					this.openingAnchor,
				);
		},
	};

	/**
	 * The end of an opening, watched or skipped: the arrival's look put away,
	 * the pilot's view back, and a failed flight handed to D6's fallback.
	 */
	private endOpening(): void {
		const run = this.opening;
		if (!run) return;
		this.opening = null;
		this.openingAnchor = null;
		this.openingOutcome = run.outcome;
		// The state the run ended in, before the clock runs on: what a watched
		// and a skipped run owe equality on (#530 D2), read by the probe.
		const p = this.world.ship.pos;
		const v = this.world.ship.vel;
		this.openingEnd = {
			steps: run.steps,
			gameTime: this.world.gameTime,
			dock: JSON.stringify(this.dock),
			pos: [p.x, p.y, p.z],
			vel: [v.x, v.y, v.z],
			orientation: this.orientation.toArray(),
			throttle: this.leg.throttle,
			regime: this.leg.regime,
		};
		if (this.openingPriorView !== null) {
			this.view = this.openingPriorView;
			this.openingPriorView = null;
		}
		this.openingOverlay?.update(null);
		// A skip lands mid-exit; the look is the arrival's, not the berth's.
		if (this.witchspace.kind !== "idle") this.witchspace = idleWitchspace();
		this.witchspaceHeldAt = null;
		this.clearArrivalRift();
		if (run.outcome === "fallback") this.openingFallback();
		else if (run.outcome === "flying") this.targetId = null;
	}

	/**
	 * #530 D6: a guided opening that could not fly in starts docked by #408
	 * D1's placement instead, from wherever the ship is. Everything the script
	 * left running is put down first — the cruise, the spool, the course, the
	 * grant and the computer — so the placement starts from a ship at rest in
	 * normal flight rather than one still under a script.
	 */
	private openingFallback(): void {
		if (this.leg.regime === "cruise") this.dropOut("opening fell back");
		this.cancelSpoolUp();
		this.leg.detour = null;
		this.leg.cruiseTrackId = null;
		const id = this.openingStationId;
		if (id) {
			const held = this.dockingStateOf(id);
			if (held.clearance.kind === "granted")
				this.dockingStates.set(
					id,
					releaseBerth({ ...held, clearance: { kind: "none" } }),
				);
		}
		this.cancelComputerApproach();
		this.leg.throttle = 0;
		console.warn("opening: the flight did not dock; placing at the station");
		if (!this.startDockedAtHome())
			console.warn(
				"first day: the guided start did not dock; it begins in flight",
			);
	}

	/**
	 * #408: what the first day's step is derived from, read off live state.
	 * Public so a probe reads the same facts the surfaces do.
	 *
	 * `offers` is the board the caller already built, so a cockpit update does
	 * not build the Requests view twice; without it, the board is asked for.
	 */
	firstDayFacts(offers?: readonly JobOffer[]): FirstDayFacts {
		const docked = this.dockPhase === "docked";
		const station =
			this.dock.phase !== "flying" && this.dock.stationId
				? stationOf(this.world.system, this.dock.stationId)
				: null;
		const journal = Object.values(this.requests.byId);
		const trackedId = this.requests.trackedRequestId;
		const tracked = trackedId ? this.requests.byId[trackedId] : undefined;
		// The tracked job when it is running — it is the one the pilot chose to
		// follow — and otherwise the first running one.
		const job =
			tracked && isRunning(tracked.status)
				? tracked
				: journal.find((request) => isRunning(request.status));
		const record = this.world.system.record;
		return {
			docked,
			dockedAt: station ? this.stationKey(station) : null,
			running: job
				? {
						reportAt: job.terms.reportAt.carrierKey,
						reportName: job.terms.reportName,
						reportSystemName: job.terms.reportSystemName,
						sameSystem:
							job.terms.reportAt.galaxyIndex === record.galaxy &&
							systemIndexOfKey(job.terms.reportAt.carrierKey) === record.index,
					}
				: null,
			settledAny: journal.some((request) => request.status === "completed"),
			localRunOnBoard:
				docked &&
				(offers ?? this.requestsView().offers).some(
					(offer) => offer.rowId === LOCAL_RUN_ROW_ID,
				),
			computerFitted: this.hasDockingComputer,
		};
	}

	/** The keys the first day names, as the player has them bound. */
	private firstDayKeys(): FirstDayKeys {
		return {
			starboard: spoken(this.bindings, "view.headStarboard"),
			clearance: spoken(this.bindings, "dock.clearance"),
			computer: spoken(this.bindings, "dock.computer"),
			cruise: spoken(this.bindings, "fly.cruise"),
			navigation: spoken(
				this.bindings,
				this.courierDeckActive ? "view.headStarboard" : "view.headPort",
			),
			forward: spoken(this.bindings, "view.headForward"),
			face: spoken(this.bindings, "fight.faceTarget"),
		};
	}

	/** The selected target as the first day reads it, or `null`. */
	private firstDayTarget(): FirstDayTarget | null {
		const selected = this.targetBody();
		if (!selected) return null;
		const station = this.world.system.contents.stations.find(
			(s) => s.id === selected.id,
		);
		return {
			key: station ? this.stationKey(station) : null,
			name: selected.name,
			inVicinity: length(sub(selected.pos, this.world.ship.pos)) <= VICINITY_KM,
			grantLive: station
				? (this.dockingSnapshot(station.id)?.grantLive ?? false)
				: false,
			computerEngaged: this.dockingComputer.engaged,
		};
	}

	/**
	 * Station control's log, kept in step with the day (#408 D3): a line when
	 * a guided pilot's step changes (`firstDayLogsStep`), and the berth the day
	 * ended at while the ship is still in it. **The one writer**: the panel
	 * below only reads what this leaves.
	 */
	private noteFirstDayStep(facts: FirstDayFacts): void {
		// Station control speaks to the pilot, and during the opening nobody is
		// flying: a skipped run steps nothing through here, so a watched one must
		// not log either, or the two would end with different logs (#530 D2).
		if (this.openingActive) return;
		if (this.dockPhase !== "docked") this.firstDayClosingStation = null;
		if (this.firstDay !== "guided") return;
		const current = firstDayStep(facts);
		if (current === this.firstDayLastStep) return;
		// The closing line is said once, at the berth the day ended in.
		if (current === "trade" && this.firstDayLastStep !== null)
			this.firstDayClosingStation = this.dock.stationId;
		if (firstDayLogsStep(this.firstDayLastStep, current)) {
			this.firstDayLog.push({
				at: this.world.gameTime,
				key: facts.dockedAt ?? facts.running?.reportAt ?? ("" as CarrierKey),
				text: `STATION CONTROL: ${firstDayText(facts, this.firstDayKeys())}`,
			});
			if (this.firstDayLog.length > FIRST_DAY_LOG_KEEP)
				this.firstDayLog.shift();
			this.consoleNotify("message");
		}
		this.firstDayLastStep = current;
	}

	/**
	 * The First day tab's content and station control's lines (#408 D3, D5).
	 * A pure read: `noteFirstDayStep` has already run for these facts.
	 */
	private firstDayPanel(facts: FirstDayFacts): FirstDayPanel {
		const current = firstDayStep(facts);
		const keys = this.firstDayKeys();
		const text = firstDayText(facts, keys);
		const guided = this.firstDay === "guided";
		const closing =
			current === "trade" &&
			this.firstDayClosingStation !== null &&
			this.firstDayClosingStation === this.dock.stationId;
		return {
			current,
			text,
			stationLine:
				guided && facts.docked && (current !== "trade" || closing)
					? text
					: null,
			consoleLine:
				guided && !facts.docked
					? firstDayConsoleLine(facts, this.firstDayTarget(), keys)
					: null,
			controls: flightControls(this.bindings),
			eject: firstDayEjectLine(
				fitted(this.commander.loadout, ESCAPE_POD),
				this.permadeath,
				ejectPrompt(this.bindings),
				fittedCapacity(this.commander.hull, this.commander.loadout),
			),
		};
	}

	/**
	 * The flight controls a guided pilot is shown on the glass (#408, the
	 * principal's playtest): throttle, pitch, yaw and roll, on the keyboard and
	 * the controller, as bound. At the top of the glass, which nothing else
	 * uses, and only while the day has the pilot flying in normal flight — the
	 * Fly and Dock-at-a-station steps — so a cruise leg and a berth are clear.
	 * What was drawn is kept on `firstDayControlsShown` for the probe.
	 */
	firstDayControlsShown: readonly string[] = [];

	private firstDayControlsBox: MarkerLabelBounds | null = null;

	private drawFirstDayControls(
		ctx: CanvasRenderingContext2D,
		w: number,
		h: number,
	): void {
		const step =
			this.firstDay === "guided" &&
			this.leg.regime === "normal" &&
			this.dockPhase === "flying"
				? firstDayStep(this.firstDayFacts())
				: null;
		if (step !== "fly" && step !== "find-station") {
			this.firstDayControlsShown = [];
			this.firstDayControlsBox = null;
			return;
		}
		const { keyboard, controller } = flightControls(this.bindings);
		const lines = [keyboard, `CONTROLLER · ${controller}`];
		ctx.save();
		ctx.font = PROMPT_FONT;
		ctx.textAlign = "center";
		ctx.fillStyle = FIRST_DAY_CONTROLS_FILL;
		const top = Math.round(h * FIRST_DAY_CONTROLS_TOP);
		if (this.view === "cockpit")
			this.cockpit.text.write(
				"controls",
				lines.map((text) => ({ text, fill: FIRST_DAY_CONTROLS_FILL })),
			);
		else
			for (const [i, text] of lines.entries())
				ctx.fillText(text, w / 2, top + i * PROMPT_LINE_HEIGHT_PX);
		const half =
			Math.max(...lines.map((text) => ctx.measureText(text).width)) / 2;
		this.firstDayControlsBox =
			this.view === "cockpit"
				? null
				: {
						left: w / 2 - half,
						top: top - PROMPT_LINE_HEIGHT_PX,
						right: w / 2 + half,
						bottom: top + lines.length * PROMPT_LINE_HEIGHT_PX,
					};
		ctx.restore();
		this.firstDayControlsShown = lines;
	}

	/**
	 * A guided pilot's line on the glass, or `""` (#408 D3). Read by
	 * `cruisePrompt` below its safety lines and a set course, and above the
	 * generic target and cruise hints it makes specific.
	 */
	private firstDayGlassPrompt(): string {
		if (this.firstDay !== "guided") return "";
		return firstDayPrompt(
			this.firstDayFacts(),
			this.firstDayTarget(),
			this.firstDayKeys(),
		);
	}

	/**
	 * Apply a carrier transition to the live world — the path #43's prototype
	 * needs and nothing in the game yet reaches.
	 *
	 * `persistent-world-state.md` §4's table has been implemented and tested
	 * since #46, and until now the only caller was its own test: nothing in
	 * flight damages a carrier, so the whole domain was unreachable from a
	 * running game. A prototype should not have to build the wire before it can
	 * ask its question, and #90 is the node that owns the wire.
	 *
	 * It is the module's writer, unedited — the clock refusal, the galaxy
	 * bound and `materializeDue` all apply, so a debug hook cannot put the
	 * world in a state a real writer could not.
	 */
	applyCarrierTransition(
		key: CarrierKey,
		event: TransitionEvent,
		hull: HullId | null,
	): void {
		// **A player's kill pays its bounty and its combat ladder in this one
		// event** (#627 D3), so no kill site can forget either: every accepted
		// Bounty naming the carrier hears it (#508 D1), and the kill is priced
		// pending until the next dock (#562 D3). `hull` is the struck carrier's
		// row, required because `CarrierKey` does not carry it.
		//
		// Adopted whatever the holdings say: a transition that is not the
		// player's kill moves only the world, and a world write saves. The adopt
		// point bumps the board when the journal heard the kill and sounds the
		// readied cue (#631).
		this.adoptHoldings(
			applyHoldEvent(this.holdings(), this.commerceWorld, {
				kind: "carrier",
				galaxyIndex: this.world.system.record.galaxy,
				key,
				transition: event,
				hull,
				targetLoadout:
					hull && armedNpc(hull)
						? (this.trafficEngagements.get(key)?.loadout ??
							(this.leg.encounter?.slot.key === key
								? this.encounterFit(this.leg.encounter)
								: undefined) ??
							this.npcFitFor(hull, key))
						: undefined,
			}),
		);
	}

	/** The effective condition of one carrier right now, for the same caller. */
	carrierCondition(key: CarrierKey) {
		return effectiveCarrier(
			this.commerceWorld.galaxies[this.world.system.record.galaxy],
			key,
			this.world.gameTime,
			this.commerceWorld,
		);
	}

	/**
	 * The whole save, world and commander, as the store asks for it.
	 *
	 * **The clock is advanced here, and that is the one-clock rule closing its
	 * last gap.** `commerceWorld.gameTime` only moves inside `withEnvelope`, so
	 * it is the time of the last *world* event — a dock, a relay observation, a
	 * trade. `commanderRecord().flight.pos` is read now. A cruise leg with no
	 * market event would therefore pair a current position with a stale clock,
	 * and `restoreWorld(…, save.world.gameTime)` would then do exactly what its
	 * own comment forbids: leave every planet an orbit out of date beside a ship
	 * that is where it is.
	 *
	 * `advanceTo` is the module's own verb and materializes any completion the
	 * advance passes, so this cannot step over one.
	 *
	 * **The advance is the snapshot's, not the live world's** (#631). This is
	 * a read: the store calls it on every write, so a world it adopted would be
	 * a changed reference at the adopt point — a dirty mark per write, each one
	 * arming the next. The live world keeps its last event's clock, which every
	 * reader already projects from (recovery is derived, never ticked, and
	 * every writer advances first). The snapshot is the same bytes it was when
	 * this wrote the advance back, because `advanceTo` is path-independent —
	 * advancing in two steps equals advancing once — which
	 * `tests/world-state.test.ts` holds across a completion.
	 */
	saveEnvelope(): SaveEnvelope {
		return {
			world: this.worldAtClock(),
			commander: this.commanderRecord(),
		};
	}

	/**
	 * #89's D4 trigger: **any** change to saved state, coalesced by the store.
	 *
	 * A no-op with no store, which is every workbench route and any probe that
	 * did not ask for one — so a call site is a bare call rather than a guard
	 * repeated a dozen times.
	 */
	private saveDirty(): void {
		this.saveStore?.markDirty();
	}

	/** D4's unconditional flushes. Deliberately **not** called on death: the
	 *  tab-close window is left open, which is #89's correction read as written. */
	saveFlush(reason: FlushReason): void {
		// **No slot argument.** `SaveStore` owns which slot is active, because the
		// debounce writes `live` off that field and a second owner here would
		// split `live` and `lastDocked` across two slots the moment anything
		// selected one.
		void this.saveStore?.flush(reason).catch((error) => {
			// D9: a failed write leaves the previous record in place. Stale
			// rather than broken, and said out loud rather than swallowed. The
			// store holds the failure against the kinds it did not write, which is
			// what the badge and its overlay read (§11.5, `saveFaultText`).
			console.error(`save: ${flushFault(reason, error)}`, error);
		});
	}

	private deathFault(): string | null {
		return this.dead ? this.saveFault : null;
	}

	/**
	 * The save fault the badge stands for, in the overlay's words, or `null`
	 * while none is held (`heldSaveFault`). The one reader for the frame loop's
	 * badge and for the overlay the badge opens, so the two cannot disagree.
	 */
	saveFaultText(): string | null {
		const fault = this.deathFault();
		if (fault !== null) return fault;
		return heldSaveFault(this.saveStore, this.saveFault);
	}

	/** Whether the badge shows: `saveFaultText() !== null` without building the
	 *  words, because the frame loop asks it every frame. */
	saveFaultShown(): boolean {
		if (this.deathFault() !== null) return true;
		return hasHeldSaveFault(this.saveStore, this.saveFault);
	}

	/**
	 * Retire the till's last refusal (#443).
	 *
	 * One name for the lifecycle rather than the same assignment at each exit:
	 * a tab press, a launch and an accepted transaction all end a refusal's
	 * life, and the fourth such path is the one that would have forgotten.
	 */
	private clearStationRefusal(): void {
		this.stationConsoleMessage = null;
	}

	/**
	 * Everything the till reads but the action, at the docked station.
	 *
	 * One builder for the press and for the Shipyard tab's rows (#583), so the
	 * row is priced on exactly the inputs a press on it will be.
	 */
	private consoleInput(
		context: NonNullable<ReturnType<Game["dockedStationContext"]>>,
	): ConsoleInput {
		return {
			commander: this.commander,
			deficits: context.envelope.deficits,
			station: context.market,
			stationKey: context.stationKey,
			economy: context.economy,
			gameTimeMin: context.gameTimeMin,
			displayTL: this.world.system.record.displayTL,
			entrustedT: custodyTonnesAboard(this.requests, this.commerceWorld),
			rungs: this.rungs(),
			hullReach: this.hullReachHere,
			commitPending:
				this.refinerySaving ||
				this.shipmentHandovers.saving ||
				this.saveStore?.commitUnsettled === true,
			services: stationServices(
				this.worldAtClock(),
				context.galaxyIndex,
				context.stationKey,
			),
		};
	}

	/** A preview selection repaints the console and never changes saved state. */
	private selectOutfitting(kind: "slot" | "candidate", name: string) {
		if (kind === "slot") {
			this.outfittingSlot = name;
			this.outfittingCandidate = "";
		} else this.outfittingCandidate = name;
		this.stationConsoleRevision += 1;
		this.clearStationRefusal();
		this.consolePress(true);
		this.updateCockpit();
	}

	/** How far a hull reaches from the system the ship is in (#185 D3): the
	 *  shipyard row and the till both read it through `hullOffer`. Kept per
	 *  system, because the answer is a function of the system and the hull and
	 *  the console asks for all seven rows on every repaint. */
	private hullReachOf: { system: string; byHull: Map<HullId, HullReach> } = {
		system: "",
		byHull: new Map(),
	};

	private readonly hullReachHere = (hull: HullId): HullReach => {
		const { galaxy, index } = this.world.system.record;
		const system = `${galaxy}:${index}`;
		if (this.hullReachOf.system !== system)
			this.hullReachOf = { system, byHull: new Map() };
		let reach = this.hullReachOf.byHull.get(hull);
		if (!reach) {
			reach = hullReachFrom(
				this.world.galaxy.systems,
				this.world.system.record,
				hull,
			);
			this.hullReachOf.byHull.set(hull, reach);
		}
		return reach;
	};

	/**
	 * Applies a complete commerce result or leaves both owner states untouched.
	 * Returns whether the till took the press: the press's sound reads it (#546).
	 */
	private transactStation(action: StationAction): boolean {
		this.advanceShipmentClock();
		const context = this.dockedStationContext();
		if (!context) return false;
		const { galaxyIndex } = context;
		const result = transactAtStation({
			...this.consoleInput(context),
			action,
		});
		if (!result.accepted) {
			// **The reason was always computed; it was the caller that dropped
			// it** (#443). A refusal to sell then read as a bug in the till,
			// which is how the node was reported — correctly, because a rule the
			// player cannot see is indistinguishable from one that is wrong. The
			// revision bump is what repaints: the console's cache key and the
			// cockpit's markup key both read it.
			// `result.reason` is not nullable on this arm: the result is
			// discriminated on `accepted`, so a refusal carries a reason. The
			// `?? "invalid-quantity"` this replaced was a default arm in all but
			// name — it would have printed "That is not a quantity." over a full
			// hold, which is #443's own failure one turn later.
			const hold = holdSummary(
				this.commander,
				this.requests,
				this.commerceWorld,
			);
			this.stationConsoleMessage = refusalSentence(result.reason, {
				freeT: hold.freeT,
				capacityT: hold.capacityT,
				entrustedT: hold.entrustedT,
			});
			this.stationConsoleRevision += 1;
			this.updateCockpit();
			return false;
		}
		this.clearStationRefusal();
		if (result.notice) this.stationConsoleMessage = result.notice;
		// The adopt point delivers a bought hull, saves, bumps the console and
		// repaints (#631).
		this.adoptHoldings(
			applyHoldEvent(this.holdings(), this.commerceWorld, {
				kind: "market",
				action,
				result,
				galaxyIndex,
				at: this.world.gameTime,
			}),
		);
		return true;
	}

	/** Resolves the live dock session once for rendering and commerce actions. */
	private dockedStationContext() {
		if (this.dock.phase !== "docked" || !this.dock.stationId) return null;
		const station = stationOf(this.world.system, this.dock.stationId);
		const galaxyIndex = this.world.system.record.galaxy;
		return {
			station,
			market: marketStationOf(station, this.world.seed),
			envelope: this.commerceWorld.galaxies[galaxyIndex],
			stationKey: this.stationKey(station),
			galaxyIndex,
			economy: this.world.system.record.economy,
			gameTimeMin: this.world.gameTime / 60,
		};
	}

	private navigationTargets(): NavBody[] {
		const ordinary = this.selectable();
		const rocks = nearRocks(
			this.fieldRockSets().filter(
				({ plan }) => plan.id === this.frameField?.id,
			),
			this.world.ship.pos,
			this.world.gameTime,
			Infinity,
		);
		const selected = isRockTargetId(this.targetId)
			? this.rockRef(this.targetId)
			: null;
		if (selected && !rocks.some(({ id }) => id === selected.id))
			rocks.push(selected);
		return [
			...ordinary,
			...rocks
				.filter((ref) => {
					if (ref.id === selected?.id) return true;
					const row = this.rockDepositRow(ref);
					return (
						row?.surveyedAt !== undefined &&
						surveyReading(
							this.rockContentsOf(ref),
							row,
							this.world.gameTime,
							SURVEY_LIFETIME_H,
						) !== null
					);
				})
				.map((ref) => ({
					...rockContact(ref),
					name: `Rock ${ref.rock.slot}`,
					distanceKm: ref.distKm,
					detail: this.surveyDesignation(ref.id, ref),
					...(ref.distKm > ROCK_DROP_KM
						? { disabledReason: `OUT OF RANGE · ${ROCK_DROP_KM} KM LIMIT` }
						: {}),
				})),
		];
	}

	private selectNavigationTarget(id: string): boolean {
		const row = this.navigationTargets().find((body) => body.id === id);
		if (!row || row.disabledReason !== undefined) {
			this.consolePress(false);
			return false;
		}
		this.targetId = id;
		this.consolePress(true);
		this.updateCockpit();
		return true;
	}

	/**
	 * The Navigation console's target list.
	 *
	 * Empty unless the panel is actually showing it. `timeToBody` integrates the
	 * cruise law per row, and paying for a list nobody is looking at would put
	 * that integration on every frame of normal flight — the panel is a view of
	 * the world, not a reason to compute one.
	 */
	private navRows(): NavRow[] {
		if (this.headLook !== "left" || this.leftTab !== "Navigation") return [];
		// The estimates refresh on `ETA_INTERVAL_S`, the same cadence the HUD's
		// single-target readout uses, and the ranges beside them refresh every
		// frame. Two rates on one row is deliberate: the range is a subtraction
		// and the estimate is an integration, and re-integrating a dozen legs
		// sixty times a second to redraw the same rounded minutes is the cost
		// this cache exists to refuse.
		const stale = this.world.gameTime - this.navEtaAt >= ETA_INTERVAL_S;
		if (stale) {
			this.navEtaCache.clear();
			this.navEtaAt = this.world.gameTime;
		}
		const rows = projectNavTargets(
			this.world.ship.pos,
			this.navigationTargets(),
			this.targetId,
			{
				filter: this.navFilter,
				previousOrder: this.navOrder,
				etaFor: ({ id }) => {
					if (isRockTargetId(id)) return null;
					const cached = this.navEtaCache.get(id);
					if (cached !== undefined) return cached;
					const body = this.bodyFor(id);
					const eta = body ? this.timeToBody(body) : null;
					this.navEtaCache.set(id, eta);
					return eta;
				},
			},
		);
		if (rows.some(({ kind }) => kind === "rock"))
			rows.sort(
				(a, b) => a.distanceKm - b.distanceKm || a.id.localeCompare(b.id),
			);
		this.navOrder = rows.map(({ id }) => id);
		return rows;
	}

	private readonly radarBuffer: ScannerContact[] = [];
	private refreshScannerContacts(
		rangeKm = this.scannerRangeKm,
		output = this.scannerContactBuffer,
	) {
		projectScannerContacts(
			this.world.ship.pos,
			this.world.system.bodies,
			this.targetId,
			{
				orientation: this.orientation,
				output,
				rangeKm,
				flooredContacts: [
					...this.contacts,
					...fieldContactsAt(
						this.world.system,
						this.world.gameTime,
						this.commerceWorld.galaxies[this.world.system.record.galaxy]
							.fieldDiscoveries,
					),
				],
			},
		);
		return this.contacts;
	}

	private tuningSummary() {
		const p = this.cruiseParams;
		const key = `${p.vMaxKms}|${p.exponent}|${p.dropRadiusKm}|${p.dropSpeedKms}|${p.vicinityKm}|${p.approachLeadS}`;
		if (key !== this.tuningKey) {
			this.tuningKey = key;
			this.tuningText = `v_max ${(p.vMaxKms / C_KMS).toFixed(0)} c · exponent ${p.exponent.toFixed(2)} · drop ${p.dropRadiusKm} km · drop speed ${p.dropSpeedKms.toFixed(1)} km/s · vicinity ${range(p.vicinityKm)} · lead ${p.approachLeadS}s`;
		}
		return this.tuningText;
	}

	private updateHud() {
		this.updateEtaEstimate();
		if (!this.hud) return;
		const { ship, system, gameTime } = this.world;

		// The nearest-station scan runs every frame — the key depends on it, so it
		// cannot be gated. What the gate skips is the string composition and the
		// DOM write: six template literals, `clock()`'s `padStart`, and the
		// `textContent` assignment, which invalidates style and layout whether or
		// not the text differs. Every displayed field changes at human speed, so at
		// 60 fps that work lands about once in sixty frames instead of every one.
		let nearest: { id: string; km: number } | null = null;
		for (const b of system.bodies) {
			if (b.kind !== "station") continue;
			const km = length(sub(b.pos, ship.pos));
			if (!nearest || km < nearest.km) nearest = { id: b.id, km };
		}
		// Each displayed value computed **once** and used in both the key and the
		// text. Two spellings of the same quantised number have to stay in step or
		// the cache skips a frame whose text really did change, and nothing would
		// report that — the readout would simply lag by an arbitrary number of
		// frames.
		const speed = length(ship.vel).toFixed(3);
		const throttle = (this.leg.throttle * 100).toFixed(0);
		const station = nearest
			? `${nearest.id} ${range(nearest.km)}`
			: "no station in system";

		// §5.1's panel: selected target, distance, time-to-target, speed in
		// multiples of c, and the drop-out. Quantised into the key at the
		// resolution it is displayed at, so the gate never skips a frame whose
		// text really did change.
		const target = this.targetBody();
		const targetKm = target ? length(sub(target.pos, ship.pos)) : null;
		const eta = this.etaCache;
		const p = this.cruiseParams;
		const state =
			this.leg.spoolLeftS > 0
				? `SPOOLING ${this.leg.spoolLeftS.toFixed(1)}s`
				: this.leg.regime === "cruise"
					? "CRUISE"
					: "normal flight";
		const speedText =
			this.leg.regime === "cruise"
				? `${(this.leg.cruiseSpeedKms / C_KMS).toFixed(2)} c`
				: `${speed} km/s`;
		// Closing speed, not absolute — the panel's job is to answer "will I
		// arrive", and against a station carried around its star at ~30 km/s the
		// absolute figure cannot. This readout is a finding of the prototype
		// rather than something §5.1 asked for.
		const closing =
			this.leg.regime === "cruise" && target
				? `closing ${this.leg.closingKms < 10 ? this.leg.closingKms.toFixed(2) : this.leg.closingKms.toFixed(0)} km/s`
				: "";
		const r = system.record;
		// Built **first**, and the change-key derived from them. The key used to be
		// a hand-written mirror of these lines — a field added to one and not the
		// other freezes on screen, and the eta field did exactly that: the key held
		// `Math.round(eta)` while the line rendered "<1", so the last second of
		// every approach never redrew. Deriving it cannot drift.
		const lines = [
			[
				`${r.name}  TL ${r.displayTL}  ${GOVERNMENT_NAMES[r.government]}`,
				`t+${clock(gameTime)}`,
				`${this.view}  assist ${this.assist ? "on" : "off"}`,
				`throttle ${throttle}%`,
				speedText,
				station,
				`seed ${this.world.seed}`,
			].join("   "),
			[
				state,
				`target ${this.targetId ?? "none"}`,
				targetKm === null ? "" : range(targetKm),
				eta === null ? "eta —" : `eta ${duration(eta)}`,
				closing,
				`charge ${this.chargeAu.toFixed(1)}/${this.chargeCapacityAu} AU`,
				// The hyperspace tank and the set course (#187). They are here and
				// not on the floor strip because `hud-and-scanner.md` §5 fixes
				// that strip at four cells and gives the tank no home at all —
				// which is a HUD question this node surfaced and did not settle.
				`fuel ${this.commander.fuelLy.toFixed(1)}/${this.fuelCapacityLy.toFixed(1)} LY`,
				(() => {
					const to = this.nextHop();
					return to ? `next ${to.name}` : "";
				})(),
				// The prompt. A prototype whose central mechanic is a keypress the
				// player has not discovered is a prototype that measures the wrong
				// thing — the first session was flown entirely in normal flight.
				this.cruisePrompt(targetKm),
				this.leg.lastLegS === null
					? ""
					: `last leg ${this.leg.lastLegS.toFixed(1)}s`,
				this.leg.lastExit,
			]
				.filter(Boolean)
				.join("   "),
			// The dials, always on screen. A tuning session where the current
			// setting is not visible produces judgements that cannot be written
			// down afterwards, which is the one thing this node has to deliver.
			[
				// The keys off the layout in force (#381 S5): every dial is an
				// ordinary command since D12, so a moved one printed its old key
				// here.
				`v_max ${(p.vMaxKms / C_KMS).toFixed(0)} c ${dialKeys(this.bindings, "vMax")}`,
				`exp ${p.exponent.toFixed(2)} ${dialKeys(this.bindings, "exponent")}`,
				`drop ${p.dropRadiusKm} km ${dialKeys(this.bindings, "dropRadius")}`,
				`below ${p.dropSpeedKms} km/s ${dialKeys(this.bindings, "dropSpeed")}`,
				`vicinity ${range(p.vicinityKm)} ${dialKeys(this.bindings, "vicinity")}`,
				`lead ${p.approachLeadS}s ${dialKeys(this.bindings, "approachLead")}`,
			]
				.map((dial) => dial.trimEnd())
				.join("   "),
		];
		// The clock is quantised into the key separately because it is *not* on
		// the first line at full resolution — `clock()` prints whole seconds, and
		// without this the gate would compare a string that changes 60 times a
		// second against itself.
		const key = `${Math.floor(gameTime)}|${lines.join("|")}`;
		if (key === this.hudKey) return;
		this.hudKey = key;
		this.hud.textContent = lines.join("\n");
	}

	/**
	 * §5's persistent mode/throttle/assist/charge strip, along the bottom of the
	 * glass.
	 *
	 * **On the glass rather than on the deck, and that is the whole design
	 * decision.** The deck's only clear band is the 2.3 mm lip outside the
	 * scanner bezel, which at the shipped dashboard pitch is a foreshortened
	 * sliver — and #94 is the recorded case of a geometrically-honest
	 * cockpit instrument being unreadable and having to be rebuilt as a
	 * compressed on-glass one. The floor is the persistent instrument *set*,
	 * not a single surface: §5's attitude and prograde markers are already
	 * here, and this joins them.
	 *
	 * Centred and sized to its content rather than spread across the full
	 * width: four cells stretched over 1440 px is a row of unrelated numbers,
	 * and the prompt and the clearance line it sits under are centred too.
	 */
	/**
	 * §5's four readings, from the ship as it is now.
	 *
	 * **One builder, because two surfaces show these.** The floor strip draws
	 * all four; the right console's Flight and Drive rows show assist and
	 * charge, and those rows shipped as labels with an empty value beside them.
	 * Wiring them from a second expression is how the console comes to say
	 * "ON" while the floor says something else about the same toggle.
	 */
	floorCells(): FloorCell[] {
		return flightFloorCells({
			regime: this.leg.regime,
			spoolLeftS: this.leg.spoolLeftS,
			jumpChargeLeftS: this.jumpCharge.leftS,
			throttle: this.leg.throttle,
			assist: this.assist,
			chargeAu: this.chargeAu,
			chargeCapacityAu: this.chargeCapacityAu,
			chargeRegenAuPerS: CHARGE_REGEN_AU_PER_S,
		});
	}

	/**
	 * The set course's chain, planned once per (course, where the ship is).
	 *
	 * **Re-derived, never remembered as a cursor**, for `galaxy-route.ts`'s own
	 * reason: a `Course` is a destination and not a chain, so an off-plan jump
	 * re-plans instead of desyncing.
	 *
	 * **But not re-planned every frame.** `courseProgress` runs `planRoute` — a
	 * 256-node Dijkstra with four typed-array allocations — and the chart
	 * already records that a getter which looks free was one full search per
	 * read. Two callers share this: §8.3's row, and `nextHop`, which
	 * `cruisePrompt` reaches from the per-frame overlay draw. They did not for a
	 * round, so the cache bought the frame nothing while the identical search
	 * ran twenty lines away — and this comment claimed otherwise.
	 *
	 * `null` is "no course, or one that does not resolve" — §5.2 owns what the
	 * second of those means and this does not restate it, because the two
	 * sentences were written separately and disagreed about which states are
	 * corrupt.
	 */
	private courseChain(): CourseChain | null {
		const course = this.course;
		if (!course) return null;
		const here = this.world.system.record;
		// **Every input `courseProgress` reads is in the key.** The ship's
		// galaxy as well as the course's — a course is per-galaxy, and §5.2
		// names what a mismatch between the two means — and the jump range,
		// which is `courseProgress`'s fourth argument and the flown hull's tank
		// (#554). A key blind to it would serve the previous hull's chain after a
		// restore replaced the hull.
		// One local, passed *and* keyed. Interpolating a constant while letting
		// `courseProgress` take its own default keyed a number this call could
		// not vary — protection the comment claimed and the key did not give.
		const maxJump = this.jumpRangeLy;
		const key = `${course.galaxy}:${course.destinationIndex}:${here.galaxy}:${here.index}:${maxJump}`;
		if (this.courseChainCache?.key !== key) {
			const progress = courseProgress(
				this.world.galaxy.systems,
				course,
				here,
				maxJump,
			);
			this.courseChainCache =
				progress === null
					? { key, chain: null }
					: {
							key,
							chain: {
								destination: progress.route.to,
								nextHop: progress.nextHop?.system ?? null,
								remaining: progress.remaining,
							},
						};
		}
		return this.courseChainCache.chain;
	}

	/**
	 * §8.3's course row **as a state**, or `null` for no row at all.
	 *
	 * Named for the state rather than the row because `courseCue` is the
	 * formatter: `courseRow(): CourseCue` beside `courseCue(): FloorCell` read
	 * as each other's inverse, and the call site said so out loud —
	 * `const courseRow = courseCue(this.courseRow())`.
	 */
	courseCueState(): CourseCue | null {
		const chain = this.courseChain();
		if (chain === null) return this.courseWithoutRoute();
		if (chain.nextHop === null)
			return { kind: "arrived", destination: chain.destination.name };
		return {
			kind: "underway",
			nextHop: chain.nextHop.name,
			remaining: chain.remaining,
			// **The gate itself, not a copy of it.** The cue reddens on exactly
			// the condition that refuses the jump, so the row and the refusal it
			// predicts cannot drift apart.
			affordable: this.jumpDecision(chain.nextHop).ok,
		};
	}

	/**
	 * A course this hull has no chain for, as a cue (#554, #185 D4).
	 *
	 * `courseProgress` answers `null` for three reasons, and only one of them
	 * is this: a destination in the ship's own galaxy that `planRoute` cannot
	 * reach at the flown hull's tank. The other two — another galaxy, an index
	 * the galaxy does not have — keep drawing no row, as before.
	 */
	private courseWithoutRoute(): CourseCue | null {
		const course = this.course;
		if (!course) return null;
		const here = this.world.system.record;
		if (course.galaxy !== here.galaxy) return null;
		const to = this.world.galaxy.systems.find(
			(s) => s.index === course.destinationIndex,
		);
		return to ? { kind: "no-route", destination: to.name } : null;
	}

	/** Whether a raider is the selected target and on the scanner (#324). */
	private raiderSelected(): boolean {
		return (
			this.raiderListed &&
			this.targetId !== null &&
			this.targetId === this.raiderContact.id
		);
	}

	/** Whether the pirate relay is the selected target (#43): it pulls the
	 *  gimbal and earns the on-target mark as a raider does. */
	private relaySelected(): boolean {
		return (
			this.relayListed &&
			this.targetId !== null &&
			this.targetId === this.relayContact.id
		);
	}

	/** Whether the relay's tender is the selected target (#351): the fourth
	 *  combat target, so it pulls the gimbal and earns the mark by name. */
	private tenderSelected(): boolean {
		return (
			this.tenderListed &&
			this.targetId !== null &&
			this.targetId === this.tenderContact.id
		);
	}

	/** Whether an ordinary carrier is the selected target (civilian-combat H3):
	 *  the third combat target #43's rule names, so it pulls the gimbal and
	 *  earns the on-target mark. */
	private trafficSelected(): boolean {
		return (
			this.targetId !== null &&
			this.trafficContacts.has(this.targetId as CarrierKey)
		);
	}

	private gunTarget(): GunTarget | null {
		if (this.raiderSelected()) {
			const encounter = this.leg.encounter;
			return {
				condition: encounter?.raider?.condition ?? null,
				inSights: (origin, aim, pos) =>
					onTargetMark(
						encounter?.phase ?? null,
						raiderInSights(origin, aim, pos),
					),
			};
		}
		if (this.relaySelected()) {
			if (this.relayView?.condition !== "operational") return null;
			return {
				condition: {
					fore: 0,
					aft: 0,
					shieldMax: 0,
					hull: this.relayHull,
					hullMax: RELAY_INTEGRITY,
					sinceStruckS: null,
				},
				inSights: relayInSights,
			};
		}
		if (this.tenderSelected())
			return { condition: this.tenderCondition, inSights: tenderInSights };
		if (this.trafficSelected()) {
			const key = this.targetId as CarrierKey;
			return {
				condition: this.trafficEngagements.get(key)?.condition ?? null,
				inSights: (origin, aim, pos) => {
					const actor = this.trafficActorByKey(key);
					return !!actor && trafficInSights(origin, aim, pos, actor.hullId);
				},
			};
		}
		return null;
	}

	private selectedTargetCondition(): GunTarget["condition"] {
		return this.gunTarget()?.condition ?? null;
	}

	/** How far the carrier's **home station** is from the pilot, or `null` when
	 *  the game cannot say. A `null`, never a 0: see `trafficDivertCue`.
	 *
	 *  **The station, not its berth.** A berth is a parking place inside a
	 *  station's interior — `CONTEXT.md`, and `docking.md` §13.2 owns the
	 *  catalogue — and this is the range to the body the berths are inside. The
	 *  glass prints `HOME`, which is the star-side word for the place and names no
	 *  parking position inside it; the berth the diverted carrier is booked into is
	 *  H3c's, and is a different fact about the same station.
	 *
	 *  **Measured from `from`, which is the camera the label is drawn from, and not
	 *  from the ship.** The name line beside this figure already prints a range
	 *  taken at `camPos`; in chase view the camera sits some hundreds of metres off
	 *  the hull, so a second figure built on `world.ship.pos` would put two ranges
	 *  on one label that answer slightly different questions and round apart at the
	 *  digits the pilot is reading. One label, one origin. */
	private homeStationKm(key: CarrierKey, from: Vec3): number | null {
		const actor = this.trafficActorByKey(key);
		if (
			!actor ||
			systemIndexOfKey(actor.key) !== this.world.system.record.index
		)
			return null;
		// The live body, not a cached one. A station is carried around its star at
		// some tens of km/s, and the figure is read every frame the mark is up.
		const home = this.world.system.bodies.find(
			(b) => b.kind === "station" && b.id === actor.homeStationId,
		);
		return home ? length(sub(home.pos, from)) : null;
	}

	/**
	 * The state word the selected carrier's name line carries, or `null`.
	 *
	 * Two predicates, and both are load-bearing: **off its schedule**
	 * (`trafficPresence`) and **still being flown** (`trafficEngagements`). Why
	 * that pair and not one is `trafficDivertCue`'s to explain, beside the word
	 * itself; repeating it here is how it goes stale.
	 *
	 * **Presence is checked before the station is looked for**, and not for
	 * tidiness: the station lookup is a `bodies.find` and a vector allocation, and
	 * the word it
	 * builds is discarded on every one of the ~17 s of shield-stripping a carrier
	 * spends with its schedule still its own.
	 *
	 *  `from` is the label's own origin — pass the camera position the mark was
	 *  projected against, so the word's figure and the range beside it are measured
	 *  from the same place. See `homeStationKm`.
	 */
	private selectedDivertCue(from: Vec3): string | null {
		if (!this.trafficSelected()) return null;
		const key = this.targetId as CarrierKey;
		if (!this.trafficEngagements.has(key)) return null;
		const presence = trafficPresence(this.carrierCondition(key));
		if (presence !== "parked-home") return null;
		return trafficDivertCue(presence, this.homeStationKm(key, from));
	}

	/** Whether the duel row shows: a raider contesting, dueling or selected. */
	private duelRowShown(): boolean {
		return showDuelRow({
			encounterPhase: this.leg.encounter?.phase ?? null,
			targetIsRaider: this.raiderSelected(),
		});
	}

	private drawFlightFloor() {
		const cells = this.floorCells();
		const line = (cells: readonly FloorCell[]) => {
			const runs = cells.map((cell, i) => ({
				text:
					[cell.label, cell.value].filter(Boolean).join(" ") +
					(i < cells.length - 1 ? "   " : ""),
				fill: FLOOR_TONE_FILL[cell.tone],
			}));
			return { text: runs.map((run) => run.text).join(""), runs };
		};
		this.cockpit.text.write("status", [
			line(cells.slice(0, 2)),
			line(cells.slice(2)),
		]);
		const course = courseCue(this.courseCueState());
		if (course) this.cockpit.text.write("course", [line([course])]);
		this.cockpit.text.write("combat", [
			line(
				duelBandCells({
					fighting: this.duelRowShown(),
					condition: this.condition,
					scooping: this.scooping,
					fuelLy: this.commander.fuelLy,
				}),
			),
		]);
		this.cockpit.text.write("lasers", [
			{ text: this.armedFireGroup.label(this.fireGroups) },
		]);
		this.floorRender = null;
		return;
	}

	/**
	 * Where a sim-space direction lands, in normalised device coordinates.
	 *
	 * The renderer's one call into `hud.ts`, public so a probe can compare it
	 * against Three.js's own projection of the mesh it is supposed to sit on —
	 * two independent routes to the same pixel, which is the only way to catch a
	 * marker that is internally consistent and still in the wrong place.
	 */
	markerNdc(dir: Vec3) {
		// The camera's rotation, not the ship's (#607 F1). The two agree in the
		// cockpit with the head forward, the only cockpit frame the glass is
		// drawn on; in chase the orbit turns the camera off the ship.
		return projectDirection(
			dir,
			this.cameraRotation(),
			(this.nearCamera.fov * Math.PI) / 180,
			this.nearCamera.aspect,
		);
	}

	/**
	 * §3's docking director, on the glass.
	 *
	 * **The funnel is centred on the optical axis, not on the station**, and that
	 * is what makes it exact rather than approximate. Check 2's nose half is the
	 * angle between the nose and the inward docking axis; the nose is the screen
	 * centre by construction, so a ring of angular radius `AXIS_TOLERANCE_DEG`
	 * about the centre maps to `tan(θ)/tan(fov/2)` in NDC with no small-angle
	 * assumption, and "the axis marker is inside the ring" is check 2's nose half
	 * and nothing else. A ring drawn *around the station* would have been a conic
	 * section flattened into a circle, and would have read wrong exactly where
	 * the pilot needs it — off to one side, early in the turn.
	 *
	 * The position half cannot be flown with the nose: it is where the ship *is*,
	 * not where it points, so it reads as a corridor bar rather than a second
	 * ring. Two rings would have said the pilot could fix both by turning.
	 */
	private drawDockingDirector(
		ctx: CanvasRenderingContext2D,
		w: number,
		h: number,
		camPos: Vec3,
	) {
		const state = this.directorFrame;
		if (!state) {
			this.directorRender = null;
			return;
		}
		ctx.save();
		// **Clipped at the old glass line.** The director is glass, and the first
		// build had no clip and drew its rings straight down over the radar. The
		// authored dash reaches above this line (0.600 of the height on the
		// centre line, against 0.66), so the director can still draw on the dash
		// between the two; `hud-and-scanner.md` §7.1 records it as open.
		// Chase has no cockpit, and no clip (#607).
		const gauge = shipCuesShown(this.view);
		ctx.beginPath();
		ctx.rect(0, 0, w, gauge ? h * GLASS_BOTTOM_FRACTION : h);
		ctx.clip();

		const cx = w / 2;
		const cy = h / 2;
		const place = (dir: Vec3) => {
			const m = this.markerNdc(dir);
			if (m.behind) return null;
			return ndcToPx(m, w, h);
		};

		// ---------------------------------------------------------------------
		// The corridor is world lines now (`docking-tunnel-mesh.ts`), drawn by
		// the composer and hidden by the hull. This only records where its
		// rings land: the throat's corners, so a probe can read the rolled
		// rectangle's tilt, and how many rings are wholly in front of the eye.
		// ---------------------------------------------------------------------
		let tunnelRingsDrawn = 0;
		let throatCornersPx: DirectorRender["throatCornersPx"] = null;
		for (const ring of state.tunnel.rings) {
			const corners = ring.corners.map((corner) =>
				place(sub(add(state.stationPos, corner), camPos)),
			);
			if (corners.some((corner) => corner === null)) continue;
			if (ring === state.tunnel.throat)
				throatCornersPx = corners as { x: number; y: number }[];
			tunnelRingsDrawn++;
		}

		// ---------------------------------------------------------------------
		// The nose cue. Glass, and on a compressed scale.
		// ---------------------------------------------------------------------
		//
		// **The ring is not a projection of the cone, and it cannot be.** At the
		// 60° field of view this game uses, check 2's 35° tolerance projects to
		// `tan(35°)/tan(30°)` — 1.21 times half the canvas height, a ring larger
		// than the screen it is drawn on. The first build drew it truthfully and
		// it read as arcs running off every edge. So the ring is a fixed size and
		// the marker's distance from centre is the error **as a fraction of the
		// tolerance**: at the rim the nose is exactly 35° off, wherever that
		// direction actually lies on the glass. The direction is true; the radius
		// is a gauge.
		const funnelRadiusPx = Math.max(54, Math.min(w, h) * 0.14);
		const funnelColour = state.blocking
			? "rgba(255, 110, 96, 0.85)"
			: state.axis.nose.within
				? "rgba(150, 255, 190, 0.8)"
				: "rgba(255, 209, 122, 0.75)";
		const funnelState: DirectorRender["funnelState"] = state.blocking
			? "blocked"
			: state.axis.nose.within
				? "clear"
				: "off-axis";
		ctx.strokeStyle = funnelColour;
		ctx.lineWidth = 1.5;
		// The funnel, its marker and its datum are a gauge about the glass's
		// centre, the cockpit's nose: in chase they are not drawn (#607 D2).
		if (gauge) {
			ctx.beginPath();
			ctx.arc(cx, cy, funnelRadiusPx, 0, Math.PI * 2);
			ctx.stroke();
		}

		const inward = scale(state.axisOut, -1);
		const projected = this.markerNdc(inward);
		let axisMarker: DirectorRender["axisMarker"] = null;
		let markerOffScale = false;
		{
			// Behind the camera the projection has no on-glass direction, so the
			// marker is placed by the negated one and flagged: the pilot is facing
			// away from the slot, and a marker silently pinned to the rim would say
			// "nearly there".
			const sign = projected.behind ? -1 : 1;
			const dx = projected.ndcX * sign;
			const dy = projected.ndcY * sign;
			const norm = Math.hypot(dx, dy);
			const ux = norm === 0 ? 0 : dx / norm;
			const uy = norm === 0 ? -1 : -dy / norm;
			const fraction = state.axis.nose.deg / state.axis.nose.toleranceDeg;
			markerOffScale = projected.behind || fraction > MARKER_MAX_FRACTION;
			const radius = Math.min(fraction, MARKER_MAX_FRACTION) * funnelRadiusPx;
			const x = cx + ux * radius;
			const y = cy + uy * radius;
			if (gauge) {
				axisMarker = { x, y };
				ctx.beginPath();
				ctx.moveTo(x, y - 7);
				ctx.lineTo(x + 7, y);
				ctx.lineTo(x, y + 7);
				ctx.lineTo(x - 7, y);
				ctx.closePath();
				ctx.stroke();
			}
		}

		// The nose itself, so the gauge has a datum to be read against.
		if (gauge) {
			ctx.beginPath();
			ctx.moveTo(cx - 5, cy);
			ctx.lineTo(cx + 5, cy);
			ctx.moveTo(cx, cy - 5);
			ctx.lineTo(cx, cy + 5);
			ctx.stroke();
		}

		// §3: a positive state and the remaining window, or the refusal *with its
		// reason* — a red mark alone never carries the consequence.
		// #521: a live grant waiting on the lane says why and for how long, in
		// amber — a wait, not a refusal, so §4's red is not spent on it.
		const clearanceText = state.blocking
			? state.blocking.text
			: state.laneWait
				? laneWaitText(state.laneWait)
				: state.grantRemainingS === null
					? "NO GRANT"
					: `CLEARED · ${duration(state.grantRemainingS)} left`;
		ctx.font = PROMPT_FONT;
		ctx.textAlign = "center";
		ctx.fillStyle = state.blocking
			? "rgba(255, 110, 96, 0.95)"
			: state.laneWait
				? "rgba(255, 209, 122, 0.95)"
				: "rgba(150, 255, 190, 0.9)";
		// Anchored to the **glass**, not to the ring. Placed relative to the ring
		// it landed below the clip and was sliced in half by it — a refusal the
		// pilot could only half read, which is the one line §3 says must carry its
		// reason.
		// Above the strip, not 16 px off the glass bottom, which is inside it.
		// Derived from the floor's own bands rather than restated, so raising
		// the strip — or the course row #117 put above it — cannot leave this
		// line sitting on top of either. The course band is subtracted whether
		// or not a course is set: see `FLOOR_BANDS`.
		if (this.view !== "cockpit")
			ctx.fillText(clearanceText, cx, floorTopY(h) - CLEARANCE_ABOVE_FLOOR_PX);
		ctx.textAlign = "left";
		ctx.restore();

		this.directorRender = {
			state,
			centre: { x: cx, y: cy },
			funnelRadiusPx,
			gauge,
			axisMarker,
			markerOffScale,
			tunnelRingsDrawn,
			throatCornersPx,
			funnelState,
			clearanceText,
			blocking: state.blocking !== null,
		};
	}

	/**
	 * Whether this frame has flight glass at all — the gate on every overlay
	 * mark and on the docking corridor's world lines, which are the director's
	 * even though they are drawn in the world.
	 *
	 * §8 M4/M10: arrival and launch are scripted, and a docked ship is not
	 * flyable. The forward station console owns the docked glass; no stale
	 * flight-floor, scanner, director, or attitude marks may leak through it.
	 * #535: nobody is flying during the opening, and a bracket on the shot would
	 * be glass the frame has no cockpit for. And a focused console replaces the
	 * forward glass: leaving target brackets there would make an HTML panel look
	 * like an accidental overlay rather than the deliberate head-turn view the
	 * cockpit contract calls for.
	 */
	private flightGlassShown(): boolean {
		if (this.deathSequence) return false;
		if (this.openingActive) return false;
		if (this.view !== "cockpit") return true;
		return (
			this.dock.phase === "flying" &&
			this.headLook === "forward" &&
			!this.mfd?.headsDown
		);
	}

	/**
	 * The cockpit's laser beams, into the frame before the cabin is drawn over
	 * them (node #806): the player's tracer while it is held, and the raider's
	 * beam while it fires. Gated as the overlay gated them — cockpit view with
	 * the flight glass up — so no beam shows while the head is at a console.
	 * Chase keeps its beams on the overlay, where nothing can be in front.
	 */
	private drawCockpitBeams(camPos: Vec3) {
		this.cockpitRaiderBeam = null;
		const raider = this.leg.raiderFiring && this.raiderListed;
		const rig =
			this.combatRig?.tracerStrokes(this.view, this.world.gameTime) ??
			NO_BEAM_STROKES;
		const mining = this.miningBeam;
		const any =
			this.leg.gunFeedback.tracerLeftS > 0 ||
			raider ||
			rig.length > 0 ||
			!!mining;
		if (!(this.view === "cockpit" && any && this.flightGlassShown())) {
			// Nothing to draw: one call to disable the pass if it drew last
			// frame, and no allocation on the frames between shots.
			if (this.beamLayer.vertexCount > 0)
				this.beamLayer.draw(NO_BEAM_STROKES, 1, 1, 1);
			return;
		}
		const strokes = this.cockpitStrokes;
		strokes.length = 0;
		if (mining)
			for (const stroke of mountBeamStrokes(
				this.miningBeamSegments(mining),
				camPos,
				this.cameraRotation(),
				(this.nearCamera.fov * Math.PI) / 180,
				this.nearCamera.aspect,
				this.world.gameTime,
			))
				strokes.push(stroke);
		if (this.leg.gunFeedback.tracerLeftS > 0)
			for (const { from, to } of this.playerBeamFrame())
				strokes.push(...tracerStrokes([from], to, this.world.gameTime));
		if (raider) {
			const from = this.onFrame(directionTo(camPos, this.raiderContact.pos));
			if (from) {
				const stroke = raiderBeamStroke(from, this.world.gameTime);
				strokes.push(stroke);
				this.cockpitRaiderBeam = { from: stroke.from, to: stroke.to };
			}
		}
		for (const stroke of rig) strokes.push(stroke);
		const canvas = this.renderer.domElement;
		this.beamLayer.draw(
			strokes,
			canvas.width,
			canvas.height,
			canvas.width / Math.max(1, this.overlay.width),
		);
	}

	/** Where a direction from the camera lands on the frame, as fractions of
	 *  it, or null when it is behind the camera or off the frame. */
	private onFrame(dir: Vec3 | null): FramePoint | null {
		if (!dir) return null;
		const m = this.markerNdc(dir);
		return m.behind || !m.onScreen ? null : ndcToPx(m, 1, 1);
	}

	private oreLine() {
		const hold = this.minedHold();
		const ore = this.fragments.filter((f) => f.ore).length;
		return `ORE ${this.minedT} T ABOARD · ${ore} FRAGMENTS · ${oreCapacityLabel(this.flownHull)} ${Math.round(hold.usedT)}/${hold.capacityT} T`;
	}

	private presentCockpitReadouts(
		ctx: CanvasRenderingContext2D,
		w: number,
		h: number,
	) {
		this.drawFlightFloor();
		const target = this.targetBody();
		const prompt = this.cruisePrompt(
			target ? length(sub(target.pos, this.world.ship.pos)) : null,
		);
		const notice =
			this.leg.dockingNotice?.text === prompt ? this.leg.dockingNotice : null;
		this.cockpit.text.write("prompt", [
			{
				text: prompt,
				fill: notice ? FLOOR_TONE_FILL[notice.tone] : PROMPT_FILL,
			},
		]);
		const notices: { text: string; fill: string; alpha?: number }[] = [];
		const arming = ejectArming(this.ejectHold);
		for (const [value, lifeS, fill] of [
			[
				this.leg.scoop,
				SCOOP_NOTICE_S,
				this.leg.scoop.accepted ? CARGO_CONTACT_CSS : FLOOR_TONE_FILL.refused,
			],
			[this.leg.charged, CHARGE_NOTICE_S, FLOOR_TONE_FILL.action],
			[this.leg.ejectRefused, EJECT_REFUSED_S, FLOOR_TONE_FILL.refused],
		] as const) {
			if (
				value.left > 0 &&
				value.text &&
				!(value === this.leg.ejectRefused && arming !== null)
			)
				notices.push({
					text: value.text,
					fill,
					alpha: Math.min(1, value.left / (lifeS * 0.4)),
				});
		}

		if (arming !== null)
			notices.push({
				text: ejectArmingText(arming),
				fill: FLOOR_TONE_FILL.action,
			});
		else if (
			this.ejectWarningDue &&
			!(this.leg.ejectRefused.left > 0 && this.leg.ejectRefused.text)
		)
			notices.push({
				text: ejectWarningText(ejectPrompt(this.bindings)),
				fill: FLOOR_TONE_FILL.action,
			});
		const hullLine = this.hullAlarmLine();
		if (hullLine)
			notices.push({ text: hullLine, fill: FLOOR_TONE_FILL.refused });
		{
			this.cockpit.text.write("ore", [
				{
					text: this.oreLine(),
					fill: "#ffd28c",
				},
			]);
			if (isRockTargetId(this.targetId))
				this.cockpit.text.write("survey", [
					{ text: this.surveyDesignation(this.targetId), fill: "#ffd28c" },
				]);
			if (this.miningNotice.left > 0)
				notices.push({ text: this.miningNotice.text, fill: "#ffd28c" });
		}
		this.cockpit.text.write("notices", notices);
		this.drawFirstDayControls(ctx, w, h);
		this.drawMissileHud(ctx, w, h, true);
		const director = this.directorState();
		if (director) {
			const text =
				director.blocking?.text ??
				(director.laneWait
					? laneWaitText(director.laneWait)
					: director.grantRemainingS === null
						? "NO GRANT"
						: `CLEARED · ${duration(director.grantRemainingS)} left`);
			this.cockpit.text.write("clearance", [
				{
					text,
					fill: director.blocking
						? FLOOR_TONE_FILL.refused
						: director.laneWait
							? FLOOR_TONE_FILL.action
							: FLOOR_TONE_FILL.confirmed,
				},
			]);
		}
	}

	private drawReadoutNotice(
		ctx: CanvasRenderingContext2D,
		w: number,
		h: number,
		glassBottom: number,
		notice: Parameters<typeof drawGlassNotice>[4],
	) {
		if (this.view !== "cockpit")
			drawGlassNotice(ctx, w, h, glassBottom, notice);
	}

	/**
	 * The eject control's row on the glass (node #703): the arming line while a
	 * hold is filling, else a standing refusal.
	 *
	 * **Arming wins**, because it is the state the pilot's hand is in now — a
	 * refusal is about a press that has already been let go. Amber while
	 * arming, on §4's grammar for an action the pilot can still stop by letting
	 * go; red for a refusal. Writes `ejectRender`, which `drawMarkers` clears
	 * at the top of every frame.
	 */
	private drawEjectNotice(
		ctx: CanvasRenderingContext2D,
		w: number,
		h: number,
		glassBottom: number,
	) {
		if (this.glassReadoutsSuppressed) return;
		const arming = ejectArming(this.ejectHold);
		const refused = this.leg.ejectRefused;
		const line =
			arming !== null
				? { text: ejectArmingText(arming), alpha: 1, refused: false }
				: refused.left > 0 && refused.text
					? {
							text: refused.text,
							// The scoop's fade: over the last stretch, not a cut.
							alpha: Math.min(1, refused.left / (EJECT_REFUSED_S * 0.4)),
							refused: true,
						}
					: null;
		if (!line) {
			const hullLine = this.hullAlarmLine();
			if (hullLine) {
				drawGlassNotice(ctx, w, h, glassBottom, {
					text: hullLine,
					alpha: 1,
					fill: FLOOR_TONE_FILL.refused,
					row: GLASS_NOTICE_ROW.eject,
				});
				this.leg.hullAlarmRender = { text: hullLine };
			}
			// #660 D12 (node #704): the warning is this row's third state and
			// its last. The hold it asks for replaces it as soon as the key goes
			// down, which is the warning answered; a refusal is about a press
			// already made. Amber, for the scoop's reason: an act the pilot can
			// still take.
			if (!this.ejectWarningDue) return;
			const text = ejectWarningText(ejectPrompt(this.bindings));
			this.drawReadoutNotice(ctx, w, h, glassBottom, {
				text,
				alpha: 1,
				fill: FLOOR_TONE_FILL.action,
				row: GLASS_NOTICE_ROW.eject,
			});
			this.leg.ejectWarningRender = { text };
			return;
		}
		this.drawReadoutNotice(ctx, w, h, glassBottom, {
			text: line.text,
			alpha: line.alpha,
			fill: line.refused ? FLOOR_TONE_FILL.refused : FLOOR_TONE_FILL.action,
			row: GLASS_NOTICE_ROW.eject,
		});
		this.leg.ejectRender = line;
	}

	/**
	 * Evaluate the director once for this frame and write the corridor's world
	 * lines from it. Runs before the composer, because the lines are in the
	 * near layer; `drawDockingDirector` reads the same evaluation after it.
	 */
	private presentDirector(camPos: Vec3) {
		const state = this.flightGlassShown() ? this.directorState() : null;
		this.directorFrame = state;
		const lines = this.tunnelLines;
		lines.root.visible = state !== null;
		if (!state) return;
		writeTunnelLines(lines, state.tunnel, state.axisOut, tunnelStyle(state));
		lines.root.position.set(
			state.stationPos.x - camPos.x,
			state.stationPos.y - camPos.y,
			state.stationPos.z - camPos.z,
		);
	}

	/**
	 * Draw the HUD markers over the rendered frame.
	 *
	 * The overlay is a 2D canvas rather than geometry in the near scene, and the
	 * reason is the layering: a marker drawn as a world object would have to pick
	 * a layer and a scale, and a reticle is neither near nor far — it is on the
	 * glass. `hud.ts` does the projection, which is why it can be checked without
	 * any of this.
	 *
	 * Everything is placed by **direction**, so a body draws its bracket in the
	 * same place whichever layer rendered it — see that module's docstring.
	 */
	private drawMarkers(camPos: Vec3) {
		this.cockpit.text.begin();
		const ctx = this.overlayCtx;
		if (!ctx) return;
		const w = this.overlay.width;
		const h = this.overlay.height;
		ctx.clearRect(0, 0, w, h);
		if (this.deathSequence) return;
		// Written again below only if a raider is selected and drawn this frame.
		this.cueRender = null;
		this.selectedRender = null;
		this.coreRender = null;
		// Cleared before any early return, so a frame that drew neither does not
		// leave the last one's readable (sage round 2 on #608).
		this.boresightRender = null;
		this.beamRender = null;
		this.hostileFireRender = { beam: null, rim: 0 };
		this.leg.ejectRender = null;
		this.leg.ejectWarningRender = null;
		this.leg.hullAlarmRender = null;
		if (this.view === "cockpit") this.presentCockpitReadouts(ctx, w, h);
		if (!this.flightGlassShown()) {
			this.cockpitPrompt.reset();
			this.combatRig?.clearOverlay();
			// The director is glass, and this frame has no glass. Leaving either
			// record standing would let a probe assert a funnel or a strip that
			// this frame deliberately did not paint.
			this.directorRender = null;
			this.floorRender = null;
			this.saturationRender = null;
			// **The one line drawn on the rails, and only that one** (node #703).
			// An arrival and a launch are scripted, so their canopy carries no
			// flight glass — but they are two of #660 D5's three refusals, and a
			// refusal not said there is a key that does nothing. Head forward
			// only: a turned head is reading a console, which replaces the glass.
			// Docked is not here, because the station console is the docked
			// glass and `stepEject` says it there.
			if (
				!this.openingActive &&
				this.view === "cockpit" &&
				this.headLook === "forward" &&
				(this.dock.phase === "arriving" || this.dock.phase === "launching")
			)
				this.drawEjectNotice(ctx, w, h, GLASS_BOTTOM_FRACTION);
			return;
		}
		const toPixels = (ndcX: number, ndcY: number) =>
			ndcToPx({ ndcX, ndcY }, w, h);
		const place = (dir: Vec3) => {
			const m = this.markerNdc(dir);
			return m.behind ? null : { ...toPixels(m.ndcX, m.ndcY), on: m.onScreen };
		};
		this.deepCueRender = null;
		this.fragmentRender = null;
		this.impactRender = null;
		this.drawDeepDepositCue(ctx, camPos, place);
		this.drawImpact(ctx, camPos, place, h);
		this.drawFragments(ctx, camPos, place, w, h);
		this.drawDrill(ctx, camPos, place, w, h);

		// The attitude reference: a short level line rolled to the system's
		// reference plane. Faint, because it is a background fact rather than
		// something to look at — but present, because in cockpit view there is no
		// hull left to read attitude off.
		const shipCues = shipCuesShown(this.view);
		const roll = shipCues
			? horizonRoll(this.orientation, SYSTEM_PLANE_NORMAL)
			: null;
		if (roll !== null) {
			ctx.save();
			ctx.translate(w / 2, h / 2);
			ctx.rotate(roll);
			ctx.strokeStyle = "rgba(120, 190, 235, 0.28)";
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.moveTo(-h * 0.16, 0);
			ctx.lineTo(-h * 0.05, 0);
			ctx.moveTo(h * 0.05, 0);
			ctx.lineTo(h * 0.16, 0);
			ctx.stroke();
			ctx.restore();
		}

		// The nose: where the ship points, which in cruise is also where it goes.
		// In the cockpit a cross at the centre of the glass. In chase the centre
		// is the camera's axis, so the nose is a pip where the ship's nose
		// points, projected through the camera (#607 D2, D4).
		// §3.8.1 (#621): a turn the assist cannot meet pulses the nose marker,
		// and drift or speed it cannot meet the velocity markers — in their own
		// tones, alpha alone, because §4 has given every hue a word.
		const cueNow = this.world.gameTime;
		const angularPulse = cueAlpha(this.saturationCue, "angular", cueNow);
		const linearPulse = cueAlpha(this.saturationCue, "linear", cueNow);
		this.saturationRender = { linear: linearPulse, angular: angularPulse };
		ctx.strokeStyle = withAlpha("rgba(200, 230, 255, 0.55)", angularPulse);
		ctx.lineWidth = 1;
		if (shipCues) {
			ctx.beginPath();
			ctx.moveTo(w / 2 - 7, h / 2);
			ctx.lineTo(w / 2 - 2, h / 2);
			ctx.moveTo(w / 2 + 2, h / 2);
			ctx.lineTo(w / 2 + 7, h / 2);
			ctx.moveTo(w / 2, h / 2 - 7);
			ctx.lineTo(w / 2, h / 2 - 2);
			ctx.stroke();
		} else {
			const bore = place(this.nose());
			if (bore?.on) {
				ctx.beginPath();
				ctx.arc(bore.x, bore.y, 4, 0, Math.PI * 2);
				ctx.moveTo(bore.x - 9, bore.y);
				ctx.lineTo(bore.x - 5, bore.y);
				ctx.moveTo(bore.x + 5, bore.y);
				ctx.lineTo(bore.x + 9, bore.y);
				ctx.stroke();
				this.boresightRender = { x: bore.x, y: bore.y };
			}
		}

		// #324 part d: cargo canisters, a small green diamond with the good and
		// range, so a pilot can find them after a kill. **Canisters that land
		// within a few pixels of each other share one marker.** A kill drops them
		// at one point, and at any range their labels printed over each other
		// into an unreadable smear on the first captured frame.
		const cargoMarks: {
			x: number;
			y: number;
			goods: string[];
			km: number;
		}[] = [];
		for (const canister of this.leg.canisters) {
			// The selected canister is drawn by the marker loop below, with the
			// ring and the label every selected target gets. Drawing it here too
			// would put a diamond inside that ring.
			if (this.isSelectedTarget(canister.id)) continue;
			const dir = directionTo(camPos, canister.pos);
			const at = dir && place(dir);
			if (!at?.on) continue;
			const km = length(sub(canister.pos, camPos));
			const near = cargoMarks.find(
				(m) => Math.hypot(m.x - at.x, m.y - at.y) < 14,
			);
			if (near) {
				near.goods.push(canister.commodity);
				near.km = Math.min(near.km, km);
			} else
				cargoMarks.push({
					x: at.x,
					y: at.y,
					goods: [canister.commodity],
					km,
				});
		}
		const labelBounds = (
			x: number,
			y: number,
			text: string,
		): MarkerLabelBounds => ({
			left: x - 3,
			top: y - 12,
			right: x + ctx.measureText(text).width + 3,
			bottom: y + 5,
		});
		const labelShift = (x: number, y: number, text: string) =>
			clearOfBlock(this.commsPlace, labelBounds(x, y, text));
		ctx.strokeStyle = CARGO_CONTACT_CSS;
		ctx.fillStyle = CARGO_CONTACT_CSS;
		ctx.lineWidth = 1.5;
		ctx.font = "11px Menlo, monospace";
		for (const mark of cargoMarks) {
			ctx.beginPath();
			ctx.moveTo(mark.x, mark.y - 6);
			ctx.lineTo(mark.x + 6, mark.y);
			ctx.lineTo(mark.x, mark.y + 6);
			ctx.lineTo(mark.x - 6, mark.y);
			ctx.closePath();
			ctx.stroke();
			const what =
				mark.goods.length === 1
					? mark.goods[0].toUpperCase()
					: `×${mark.goods.length}`;
			const cargoText = `CARGO ${what}  ${range(mark.km)}`;
			ctx.fillText(
				cargoText,
				mark.x + 10 + labelShift(mark.x + 10, mark.y + 4, cargoText),
				mark.y + 4,
			);
		}
		// The production gun's tracer: in the cockpit it is in the frame, behind
		// the cabin (`drawCockpitBeams`, node #806), and over the whole frame in
		// chase, where there is no glass (sage #328 — a chase view
		// with no tracer is the dead-key defect again). The rig draws its own
		// below, and with the rig on the trigger never reaches this gun.
		// The raider's fire and its hits on the player (#324, found missing in
		// the second playtest): its beam while it fires — in the frame behind the
		// cabin in the cockpit, here in chase — and a canopy rim for a moment after a hit lands.
		const glassBottom = this.view === "cockpit" ? GLASS_BOTTOM_FRACTION : 1;
		// In the cockpit the beam is in the frame, behind the cabin (node #806);
		// the overlay keeps only its record, in its own pixels.
		const cockpitBeam = this.cockpitRaiderBeam;
		if (this.view === "cockpit") {
			if (cockpitBeam)
				this.hostileFireRender.beam = {
					from: { x: cockpitBeam.from.x * w, y: cockpitBeam.from.y * h },
					to: { x: cockpitBeam.to.x * w, y: cockpitBeam.to.y * h },
				};
		} else if (this.leg.raiderFiring && this.raiderListed) {
			const toRaider = directionTo(camPos, this.raiderContact.pos);
			const raiderAt = toRaider && place(toRaider);
			if (raiderAt?.on) {
				// In chase the hull is on screen, and the beam ends on it (sage #330).
				const shipDir = directionTo(camPos, this.world.ship.pos);
				const shipAt = shipDir && place(shipDir);
				const to = shipAt?.on
					? { x: shipAt.x, y: shipAt.y }
					: { x: w / 2, y: h };
				drawEnemyBeam(ctx, raiderAt, to, this.world.gameTime);
				this.hostileFireRender.beam = {
					from: { x: raiderAt.x, y: raiderAt.y },
					to,
				};
			}
		}
		const rim = this.leg.struckFor / STRUCK_FLASH_S;
		drawStruckRim(ctx, w, h, glassBottom, rim);
		this.hostileFireRender.rim = Math.max(0, rim);
		// **One fade, one draw, one record, for both notices.** The two state
		// machines stay apart — `nextScoopNotice` is keyed on a canister and
		// `nextChargeNotice` on a read guard, and neither may push the other off
		// the glass — but the step that turns a standing notice into pixels is
		// the same step, and it was written twice before this (sage #477). A
		// third row copies nothing.
		const paintNotice = (
			notice: { text: string; left: number },
			lifeS: number,
			fill: string,
			row: number,
		): number | null => {
			if (!(notice.left > 0 && notice.text)) return null;
			// It fades over its last stretch rather than cutting, so a notice
			// reads as one event even when three land within a few seconds of
			// each other.
			const alpha = Math.min(1, notice.left / (lifeS * 0.4));
			this.drawReadoutNotice(ctx, w, h, glassBottom, {
				text: notice.text,
				alpha,
				fill,
				row,
			});
			return alpha;
		};
		// The scoop's acknowledgement (#324). In **every** view, not only the
		// cockpit: the canister marker is drawn in both, so the event that
		// removes it has to be answered in both.
		//
		// §4's grammar: green confirms, red refuses. A full hold drawn in the
		// cargo green read as a successful scoop (sage #355).
		const scoopAlpha = paintNotice(
			this.leg.scoop,
			SCOOP_NOTICE_S,
			this.leg.scoop.accepted ? CARGO_CONTACT_CSS : FLOOR_TONE_FILL.refused,
			GLASS_NOTICE_ROW.scoop,
		);
		this.leg.scoopRender =
			scoopAlpha === null
				? null
				: {
						text: this.leg.scoop.text,
						alpha: scoopAlpha,
						accepted: this.leg.scoop.accepted,
					};
		// The sustained-fire rung's, on the row above it (#457). In every view
		// for the scoop's reason: the act is the pilot's own, and a pilot who
		// pulled back to chase to see what they were shooting at is the one the
		// flight report was written by.
		//
		// **Amber, on §4's grammar.** Cyan is passive instrumentation, green
		// confirms a state the pilot asked for, and red is refusal — which the
		// law already speaks in red at a hostile berth
		// (`docking-director.ts`), so a charge drawn red would be the same word
		// for the consequence and for the act that earned it. Amber is §4's
		// actionable prompt, and the charge is exactly that: the clock has
		// crossed, the divert has not, and stopping now is still a thing the
		// pilot can do. It is a look decision, so it is the frame and the
		// principal that settle it rather than this comment.
		const chargedAlpha = paintNotice(
			this.leg.charged,
			CHARGE_NOTICE_S,
			FLOOR_TONE_FILL.action,
			GLASS_NOTICE_ROW.charge,
		);
		this.leg.chargedRender =
			chargedAlpha === null
				? null
				: { text: this.leg.charged.text, alpha: chargedAlpha };
		// The eject control's row (node #703), in every view for the scoop's
		// reason: it answers the pilot's own key.
		this.drawEjectNotice(ctx, w, h, glassBottom);
		// The gimballed beam's point on the glass (#324): the tracer ends there,
		// and while the gimbal has turned the beam off the boresight a small pip
		// shows where it points.
		const beam = this.beamAim();
		const beamAt = place(beam);
		if (
			beamAt?.on &&
			angleBetween(beam, this.weaponAim()) > 0.2 * (Math.PI / 180)
		) {
			ctx.strokeStyle = "rgba(116, 234, 255, 0.9)";
			ctx.lineWidth = 1.5;
			ctx.beginPath();
			ctx.arc(beamAt.x, beamAt.y, 5, 0, Math.PI * 2);
			ctx.stroke();
		}
		// The cockpit's tracer is in the frame, behind the cabin
		// (`drawCockpitBeams`, node #806); chase has no cabin and keeps its own.
		const chaseMining = this.view === "chase" && this.miningBeam;
		this.chaseMiningRender = 0;
		if (chaseMining) this.drawChaseMiningBeam(ctx, w, h, chaseMining);
		if (this.leg.gunFeedback.tracerLeftS > 0 && this.view === "chase") {
			// From the hull's muzzles, its range along the beam, as the camera
			// sees it (#607 D3). Not the cockpit's ports on a glass chase does
			// not have.
			const segments = this.playerBeamPx(w, h);
			drawTracerSegments(ctx, segments, this.world.gameTime);
			this.beamRender = segments;
		}
		// The rig's tracer is in the frame too (`drawCockpitBeams`, node #806).
		// Its struck rim stays here, separate from its tracer: outgoing fire is gated on the trigger
		// being held and incoming fire is not, and a player being shot while not
		// shooting back is the case that needs telling about most.
		this.combatRig?.drawStruck(ctx, w, h, this.view, GLASS_BOTTOM_FRACTION);

		// Prograde and retrograde — the map's HUD constraint, and the thing that
		// makes assist-off flyable at all: with the assist off the nose and the
		// velocity disagree permanently, and this is the only thing on screen that
		// says which way the ship is actually moving.
		const vel = prograde(this.world.ship.vel, PROGRADE_MIN_KMS);
		if (vel) {
			const fwd = place(vel);
			if (fwd?.on) {
				ctx.strokeStyle = withAlpha("rgba(150, 255, 190, 0.85)", linearPulse);
				ctx.beginPath();
				ctx.arc(fwd.x, fwd.y, 6, 0, Math.PI * 2);
				ctx.moveTo(fwd.x - 10, fwd.y);
				ctx.lineTo(fwd.x - 6, fwd.y);
				ctx.moveTo(fwd.x + 6, fwd.y);
				ctx.lineTo(fwd.x + 10, fwd.y);
				ctx.moveTo(fwd.x, fwd.y - 10);
				ctx.lineTo(fwd.x, fwd.y - 6);
				ctx.stroke();
			}
			const back = place(scale(vel, -1));
			if (back?.on) {
				ctx.strokeStyle = withAlpha("rgba(255, 160, 150, 0.7)", linearPulse);
				ctx.beginPath();
				ctx.arc(back.x, back.y, 6, 0, Math.PI * 2);
				ctx.moveTo(back.x - 4, back.y - 4);
				ctx.lineTo(back.x + 4, back.y + 4);
				ctx.moveTo(back.x + 4, back.y - 4);
				ctx.lineTo(back.x - 4, back.y + 4);
				ctx.stroke();
			}
		}

		// Missile tracking pips are cockpit cues in world direction; float64
		// sim positions never pass through the scene graph.
		if (shipCues)
			for (const missile of this.missileCombat.missiles) {
				const dir = directionTo(camPos, missile.pos),
					at = dir && place(dir);
				if (!at?.on) continue;
				ctx.save();
				ctx.strokeStyle = missile.targetId === "player" ? "#ff8068" : "#b8e9ef";
				ctx.beginPath();
				ctx.moveTo(at.x, at.y - 4);
				ctx.lineTo(at.x + 4, at.y + 4);
				ctx.lineTo(at.x - 4, at.y + 4);
				ctx.closePath();
				ctx.stroke();
				ctx.restore();
			}
		this.drawDockingDirector(ctx, w, h, camPos);
		this.drawMissileHud(ctx, w, h, shipCues);
		this.floorRender = null;

		// The prompt, on the glass rather than only in the corner: the mechanic it
		// names is the one the whole prototype is about, and the first flight of
		// this build was spent in normal flight watching a distance not change.
		const promptTarget = this.targetBody();
		const prompt = this.cruisePrompt(
			promptTarget ? length(sub(promptTarget.pos, camPos)) : null,
		);
		// The docking notice's plate, reserved below against the marker labels.
		let noticePlate: MarkerLabelBounds | null = null;
		if (prompt) {
			const x = w / 2;
			// **Above the floor's bands, derived from them.** This was `h * 0.62`,
			// which at the shipped glass bottom of `h * 0.66` is a gap of 0.04h —
			// 36 px at 900, or the strip's own 26 plus ten. §5.1 already says the
			// strip draws "below the cruise prompt", so the prompt is anchored to
			// the floor and was merely spelled as a fraction that happened to
			// clear it. #117's course row went into that gap and the two drew on
			// top of each other: `COURSE ERBILE 6 jumps` and "press ` to jump to
			// ERBILE" on one baseline, both centred. No probe row saw it — the
			// record each writes is perfectly correct — and it was obvious in the
			// first captured frame.
			const y = floorTopY(h) - PROMPT_ABOVE_FLOOR_PX;
			ctx.font = PROMPT_FONT;
			ctx.textAlign = "center";
			const m = ctx.measureText(prompt);
			const promptWidth = m.width;
			// **A plate behind a docking notice** (#597, the principal's ruling on
			// the sheet). The line lands on the slot whenever a station is near,
			// and red over lit plating and a nameplate did not read. Drawn for the
			// notice, and since node #1290 for every prompt.
			// One predicate for the plate and the tone, so the two cannot disagree.
			const notice =
				this.leg.dockingNotice?.text === prompt ? this.leg.dockingNotice : null;
			if (this.view !== "cockpit") {
				const left = x - promptWidth / 2 - PROMPT_PLATE_PAD_PX;
				const top = y - m.actualBoundingBoxAscent - PROMPT_PLATE_PAD_PX / 2;
				const width = promptWidth + 2 * PROMPT_PLATE_PAD_PX;
				const height =
					m.actualBoundingBoxAscent +
					m.actualBoundingBoxDescent +
					PROMPT_PLATE_PAD_PX;
				ctx.fillStyle = PROMPT_PLATE_FILL;
				ctx.fillRect(left, top, width, height);
				noticePlate = {
					left,
					top,
					right: left + width,
					bottom: top + height,
				};
			}
			// §4's tone: the notice's own, else the prompt's amber.
			ctx.fillStyle = notice ? FLOOR_TONE_FILL[notice.tone] : PROMPT_FILL;
			if (this.view !== "cockpit") ctx.fillText(prompt, x, y);
			this.cockpitPrompt.setCenteredPrompt(prompt, x, y, promptWidth);
			ctx.textAlign = "left";
		} else {
			this.cockpitPrompt.reset();
		}
		this.drawFirstDayControls(ctx, w, h);
		this.combatRig?.drawOverlay(
			ctx,
			w,
			h,
			this.view,
			this.bindings,
			(text, fill) =>
				this.cockpit.text.append("prototype-combat", [{ text, fill }]),
		);

		// The selected target owns the amber sky marker. Green remains prograde,
		// and the other bodies stay cool blue navigation context.
		ctx.font = "11px Menlo, monospace";
		this.markerLabels.beginFrame(this.world.gameTime);
		const occupiedLabels: MarkerLabelBounds[] = this.commsPlace
			? [this.commsPlace]
			: [];
		// **The labels draw after the prompt**, so a carrier's name printed
		// straight through the plate on the first sheet (#597). Reserved here,
		// the declutter pass moves context off it the way it does off the
		// selected label.
		if (noticePlate) occupiedLabels.push(noticePlate);
		const selectedBody = this.targetBody();
		const selectedDir = selectedBody && directionTo(camPos, selectedBody.pos);
		const selectedAt = selectedDir && place(selectedDir);
		// **#324's firing cue is the selected target's own marker**, not a second
		// aiming language (§3). A raider's ring and edge arrow take the duel tone
		// — amber, red while it fires — and an on-target mark when a shot along
		// the sightline would land now. The laser is a ray, so that is the whole
		// of a firing solution: there is no lead to draw.
		//
		// **Only in the duel.** The raider is selectable from the contest on, but
		// `stepEncounter` flies `stepDuel` in the duel phase alone, so a mark in
		// the contest would promise a shot that does nothing.
		const raiderSelected = selectedBody !== null && this.raiderSelected();
		const raiderTone = raiderCueTone(this.leg.raiderFiring);
		const selectedColour = raiderSelected
			? FLOOR_TONE_FILL[raiderTone]
			: "rgba(255, 214, 120, 0.95)";
		const onTarget =
			selectedBody !== null &&
			!!this.gunTarget()?.inSights(
				this.weaponOrigin(),
				this.beamAim(),
				selectedBody.pos,
			);
		// Read once for the frame, not at each of the two places that needs them.
		// The declutter reservation and the paint have to agree about what is drawn
		// here, and deriving the same string twice across a hundred lines of draw
		// code is the way they stop agreeing.
		//
		// **And read only when the mark is actually on the glass.** Both of these
		// are consumed solely by the reservation and the paint, each of which is
		// already gated on the projection landing inside the overlay, and the divert
		// cue in particular walks the system's bodies for the home station. A target
		// behind the camera is selected just as surely as one in front of it, and
		// owes no work to a label that is not drawn.
		const markOnGlass = selectedAt?.on === true;
		const targetCondition = markOnGlass ? this.selectedTargetCondition() : null;
		const divertCue = markOnGlass ? this.selectedDivertCue(camPos) : null;
		// The selected target's name beside its edge arrow, when it is off the
		// glass. Reserved for the Core mark alone, after the walk: the context
		// labels' order against it is unchanged by node #478.
		let edgeLabel: MarkerLabelBounds | null = null;
		const selectedLabel = (name: string, km: number) =>
			`${name}  ${range(this.displayTargetKm(selectedBody, km))}${onTarget ? "  ON TARGET" : ""}${
				divertCue ? `  ${divertCue}` : ""
			}`;
		if (raiderSelected)
			this.cueRender = {
				tone: raiderTone,
				onTarget,
				at: selectedAt?.on ? { x: selectedAt.x, y: selectedAt.y } : null,
			};
		if (
			selectedBody &&
			selectedAt?.on &&
			onTarget &&
			this.leg.gunFeedback.tracerLeftS > 0
		)
			drawLaserImpact(
				ctx,
				selectedAt,
				impactRadiusPx(
					length(sub(selectedBody.pos, camPos)),
					h / ((this.nearCamera.fov * Math.PI) / 180),
				),
				laserPhase(this.world.gameTime),
			);
		let selectedShift = 0;
		// Reserve the selected label before the stable station/ship walk below.
		// Its label is never submitted to decluttering, so context can disappear
		// behind it but it can never disappear behind context.
		if (selectedBody && selectedAt?.on) {
			const text = selectedLabel(
				selectedBody.name,
				length(sub(selectedBody.pos, camPos)),
			);
			selectedShift = Math.max(
				labelShift(selectedAt.x + 20, selectedAt.y + 4, text),
				targetCondition
					? labelShift(
							selectedAt.x + TARGET_CONDITION_DX,
							selectedAt.y + TARGET_CONDITION_DY,
							TARGET_CONDITION_WIDEST,
						)
					: 0,
			);
			occupiedLabels.push(
				labelBounds(selectedAt.x + 20 + selectedShift, selectedAt.y + 4, text),
			);
			// **The line under the name reserves its own room, against its widest
			// reading and not this one's.** It went unreserved entirely while only a
			// raider could ever be shot at, and a station label drawn on top of it is
			// the exact defect §3's declutter pass exists to stop. The widest rather
			// than the live text for the floor strip's reason: every pool on it
			// changes while the beam is on, and a reservation keyed to the digits
			// would let a neighbour in and out as they ran down.
			if (targetCondition) {
				occupiedLabels.push(
					labelBounds(
						selectedAt.x + TARGET_CONDITION_DX + selectedShift,
						selectedAt.y + TARGET_CONDITION_DY,
						TARGET_CONDITION_WIDEST,
					),
				);
			}
		}
		const rockSelected = isRockTargetId(this.targetId)
			? this.targetBody()
			: null;
		for (const body of rockSelected
			? [...this.selectable(), rockSelected]
			: this.selectable()) {
			const dir = directionTo(camPos, body.pos);
			if (!dir) continue;
			const selected = this.isSelectedTarget(body.id);
			// An unselected canister keeps the clustered green diamond above: a
			// kill drops them at one point, and brackets on each would be the
			// smear that clustering was added to stop.
			if (body.kind === "cargo" && !selected) continue;
			const at = place(dir);
			if (at?.on) {
				const r = selected ? 14 : 7;
				ctx.strokeStyle = selected
					? selectedColour
					: "rgba(140, 190, 220, 0.4)";
				ctx.lineWidth = selected ? 1.5 : 1;
				if (selected) {
					ctx.beginPath();
					ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
					ctx.stroke();
					const km = length(sub(body.pos, camPos));
					ctx.fillStyle = selectedColour;
					if (onTarget) {
						// A filled centre: a shot along the sightline lands now.
						ctx.beginPath();
						ctx.arc(at.x, at.y, 4, 0, Math.PI * 2);
						ctx.fill();
					}
					const label = selectedLabel(body.name, km);
					ctx.fillText(label, at.x + r + 6 + selectedShift, at.y + 4);
					// The selected target's shields and hull under its name (#324, the
					// principal's ruling), in the duel row's tones — and for every
					// combat target that has a condition, not the raider alone (#395).
					const line = targetCondition
						? targetConditionLine(targetCondition)
						: null;
					if (line) {
						ctx.fillStyle = FLOOR_TONE_FILL[line.tone];
						ctx.fillText(
							line.text,
							at.x + TARGET_CONDITION_DX + selectedShift,
							at.y + TARGET_CONDITION_DY,
						);
						ctx.fillStyle = selectedColour;
					}
					this.selectedRender = {
						id: body.id,
						text: label,
						onTarget,
						conditionLine: line?.text ?? null,
						conditionPaint: line
							? {
									x: at.x + TARGET_CONDITION_DX + selectedShift,
									y: at.y + TARGET_CONDITION_DY,
								}
							: null,
					};
					continue;
				}
				// Corner brackets rather than a box: a closed square over a distant
				// station hides the thing it is marking.
				for (const [sx, sy] of [
					[-1, -1],
					[1, -1],
					[-1, 1],
					[1, 1],
				]) {
					ctx.beginPath();
					ctx.moveTo(at.x + sx * r, at.y + sy * r - sy * (r * 0.45));
					ctx.lineTo(at.x + sx * r, at.y + sy * r);
					ctx.lineTo(at.x + sx * r - sx * (r * 0.45), at.y + sy * r);
					ctx.stroke();
				}
				if (
					body.kind === "station" ||
					body.kind === "ship" ||
					body.kind === "relay"
				) {
					const km = length(sub(body.pos, camPos));
					const text = `${body.name}  ${range(km)}`;
					const x = at.x + r + 6;
					const y = at.y + 4;
					const bounds = labelBounds(x, y, text);
					if (
						bounds.right > w ||
						bounds.top < 0 ||
						bounds.bottom > h ||
						!this.markerLabels.claim(
							body.id,
							bounds,
							occupiedLabels,
							this.world.gameTime,
						)
					)
						continue;
					ctx.fillStyle = "rgba(140, 190, 220, 0.55)";
					ctx.fillText(text, x, y);
				}
				continue;
			}
			if (!selected) continue;
			const edge = edgeOf(dir, this.orientation, EDGE_MARGIN);
			const p = toPixels(edge.ndcX, edge.ndcY);
			ctx.save();
			ctx.translate(p.x, p.y);
			ctx.rotate(-edge.angleRad);
			ctx.fillStyle = selectedColour;
			ctx.beginPath();
			ctx.moveTo(11, 0);
			ctx.lineTo(-6, 6);
			ctx.lineTo(-6, -6);
			ctx.closePath();
			ctx.fill();
			ctx.restore();
			ctx.fillStyle = "rgba(255, 214, 120, 0.8)";
			const edgeText = `${body.name}  ${((angleOffNose(dir, this.nose()) * 180) / Math.PI).toFixed(0)}° off`;
			const edgeY = Math.min(h - 10, Math.max(20, p.y + 22));
			const edgeInset = Math.min(w - 120, Math.max(10, p.x - 48));
			const edgeX =
				edgeInset + labelShift(edgeInset, edgeY, `${body.name}  180° off`);
			ctx.fillText(edgeText, edgeX, edgeY);
			// Reserved against its widest reading, for the condition line's reason:
			// a box that follows the digits would let CORE in and out as they ran.
			edgeLabel = labelBounds(edgeX, edgeY, `${body.name}  180° off`);
		}

		// The Core mark is the glass's lowest rank, so it goes last (§5.5), and
		// the selected target's edge label outranks it as its on-glass one does.
		if (edgeLabel) occupiedLabels.push(edgeLabel);
		this.drawCoreMark(ctx, shipCues ? this.coreDir : null, {
			place,
			labelBounds,
			occupied: occupiedLabels,
			w,
			h,
		});
	}

	/**
	 * **The Core mark** (`hud-and-scanner.md` §5.5, node #478): where the
	 * cluster's centre lies from this system. The sky shows the cluster as points
	 * and the core cone is under the invented layer's own density everywhere
	 * (`measure-sky-density.ts core`), so the bearing is given by instrument
	 * rather than by light. A background fact, so it takes the attitude
	 * reference's cool tone and the lowest rank: its label is admitted last, only
	 * where nothing above it has claimed the room. The brackets are not
	 * decluttered and may cross another mark or name. On the glass only — no edge
	 * arrow, which would be a second permanent edge cue beside the selected
	 * target's. `core` is `null` where the frame has no glass for it.
	 */
	/** Plated and fitted to the viewport, including the narrow cockpit. The
	 * record is written from the painted text, as the flight floor's is. */
	private drawMissileHud(
		ctx: CanvasRenderingContext2D,
		w: number,
		h: number,
		shown: boolean,
	) {
		this.leg.missileRender = null;
		if (!shown || !flightLive(this.dock.phase)) return;
		const control = this.missileCombat,
			now = this.world.gameTime;
		const incoming = control.missiles.some((m) => m.targetId === "player");
		const nearest = Math.min(
			...control.missiles
				.filter((m) => m.targetId === "player")
				.map((m) => length(sub(m.pos, this.world.ship.pos))),
		);
		const ammo = missileAmmo(this.commander.loadout);
		const capacity = this.flownCapacity().missiles;
		const ecm = fittedEcm(this.commander.loadout);
		if (!capacity && !ecm.radiusKm && !incoming && control.noticeUntil <= now)
			return;
		const lock = control.lock?.seconds ?? 0;
		const state =
			lock >= MISSILE.lockS
				? "LOCKED"
				: lock > 0
					? `LOCK ${Math.floor((lock / MISSILE.lockS) * 100)}%`
					: "NO LOCK";
		const left = Math.max(0, control.ecmReadyAt - now);
		const lines = [
			...(incoming ? [`INCOMING MISSILE · ${nearest.toFixed(2)} km`] : []),
			...(capacity
				? [
						`MISSILES ${ammo}/${capacity} · ${state} · ${spoken(this.bindings, "fight.launchMissile")}`,
					]
				: []),
			...(ecm.radiusKm
				? [
						`ECM ${left > 0 ? `${left.toFixed(1)}s` : "READY"} · ${ecm.radiusKm.toFixed(2)} km · ${spoken(this.bindings, "fight.ecm")}`,
					]
				: []),
			...(control.noticeUntil > now ? [control.notice] : []),
		];
		if (this.view === "cockpit") {
			this.cockpit.text.write(
				"missiles",
				lines.map((text) => ({ text, fill: incoming ? "#ff8068" : "#b8e9ef" })),
			);
			this.leg.missileRender = null;
			return;
		}
		ctx.save();
		ctx.font = "13px Menlo, monospace";
		ctx.textAlign = "center";
		const width = Math.max(...lines.map((s) => ctx.measureText(s).width)) + 20;
		const fit = Math.min(1, (w - 24) / width),
			x = w / 2,
			y = h * 0.13;
		ctx.translate(x, y);
		ctx.scale(fit, fit);
		ctx.fillStyle = "rgba(4, 10, 17, 0.9)";
		ctx.fillRect(-width / 2, -15, width, lines.length * 19 + 8);
		ctx.fillStyle = incoming ? "#ff8068" : "#b8e9ef";
		for (const [i, line] of lines.entries()) ctx.fillText(line, 0, i * 19);
		ctx.restore();
		this.leg.missileRender = {
			text: lines.join("\n"),
			incoming,
			x: x - (width * fit) / 2,
			y: y - 15 * fit,
			width: width * fit,
			height: (lines.length * 19 + 8) * fit,
		};
	}

	private drawCoreMark(
		ctx: CanvasRenderingContext2D,
		core: Vec3 | null,
		layout: CoreMarkLayout,
	) {
		const { place, labelBounds, occupied, w, h } = layout;
		const coreAt = core && place(core);
		if (!coreAt?.on) return;
		ctx.strokeStyle = CORE_MARK_STROKE;
		ctx.fillStyle = CORE_MARK_STROKE;
		ctx.lineWidth = 1;
		// A dot between two brackets, `( · )`: no other mark on the glass is that
		// shape, so it reads without its hue (§4).
		const r = CORE_MARK_RADIUS_PX;
		ctx.beginPath();
		ctx.arc(coreAt.x, coreAt.y, r, Math.PI * 0.7, Math.PI * 1.3);
		ctx.moveTo(
			coreAt.x + r * Math.cos(-Math.PI * 0.3),
			coreAt.y + r * Math.sin(-Math.PI * 0.3),
		);
		ctx.arc(coreAt.x, coreAt.y, r, -Math.PI * 0.3, Math.PI * 0.3);
		ctx.stroke();
		ctx.beginPath();
		ctx.arc(coreAt.x, coreAt.y, 1.5, 0, Math.PI * 2);
		ctx.fill();
		const x = coreAt.x + r + 6;
		const y = coreAt.y + 4;
		const bounds = labelBounds(x, y, CORE_MARK_LABEL);
		const labelled =
			bounds.right <= w &&
			bounds.top >= 0 &&
			bounds.bottom <= h &&
			this.markerLabels.claim(
				CORE_MARK_LABEL_ID,
				bounds,
				occupied,
				this.world.gameTime,
			);
		if (labelled) ctx.fillText(CORE_MARK_LABEL, x, y);
		this.coreRender = { at: { x: coreAt.x, y: coreAt.y }, labelled };
	}

	/** The overlay's backing store, in CSS pixels — not device pixels: the
	 *  markers are line work a fraction of a pixel wide, and drawing at the
	 *  device ratio without scaling the context would halve them on a retina
	 *  display. */
	private sizeOverlay() {
		this.overlay.width = window.innerWidth;
		this.overlay.height = window.innerHeight;
	}

	/**
	 * **The pixel ratio is re-applied here, and that is the fix for a real
	 * artefact rather than housekeeping.**
	 *
	 * `setPixelRatio` was called once, at construction, and the composer was
	 * never told a ratio at all. `EffectComposer` sizes its own targets from
	 * what it is given, so after any resize its render targets were CSS pixels
	 * while the renderer's drawing buffer was CSS pixels times the ratio. The
	 * two then disagree, and `UnrealBloomPass` — which samples a mip chain with
	 * texel offsets computed from its own resolution — reads outside its
	 * footprint.
	 *
	 * **The flicker's account lives here**, because four places were each
	 * claiming to be its cause.
	 *
	 * **All of it is one person's eye, and that is worth saying before the rest
	 * of it.** The artefact does not reproduce headlessly — 25 frames in chase
	 * view on a software rasteriser show only the terminator moving — so there
	 * is no recording, no before/after capture and no repeatable procedure
	 * here. Everything below is the principal reporting what he saw on his own
	 * machine, in a session on 2026-08-27, and none of it is stronger than
	 * that.
	 *
	 * What he reported: black rectangles, roughly one coarse bloom texel
	 * across, appearing and vanishing as the frame moves; the same on a build
	 * of `main` served alongside this branch, which is what places the artefact
	 * before this work rather than in it; gone when bloom is switched off,
	 * which is what points at bloom; and smaller but still present after the
	 * mip fix, which is the whole basis for saying that one helped.
	 *
	 * Two candidate inputs were found and both guarded — mip levels built from
	 * an odd start (`bloomResolution`) and non-finite fragment colours
	 * (`SANITISE_GLSL`). Neither is a diagnosis. Whether the second finishes it
	 * is unknown at the time of writing. Anyone reopening this should start by
	 * getting a capture, because the next person will otherwise inherit the
	 * same four unfalsifiable stories this comment replaced.
	 *
	 * The pixel-ratio re-application below is *not* one of those candidates. It
	 * was investigated as one and ruled out. The measurement: with a page opened
	 * at `deviceScaleFactor` 1 and again at 2, then resized,
	 * `renderer.getDrawingBufferSize()` and the composer's `renderTarget1` were
	 * read back and compared — 1000x640 against 1000x640, and 2000x1280 against
	 * 2000x1280, on this branch *and* on main. `EffectComposer.setSize` applies
	 * the ratio itself, so the mismatch this was going to fix does not exist.
	 * It is kept for the display-move case only, where `devicePixelRatio`
	 * changes and a value captured at construction is simply stale.
	 *
	 * Moving a window between displays is the case that bites hardest, because
	 * `devicePixelRatio` itself changes — a retina laptop at 2, an external
	 * panel at 1 — and the value captured at construction is then simply wrong.
	 * It is read again here rather than remembered.
	 */
	private onResize() {
		this.sizeOverlay();
		const scale = this.effectiveRenderScale();
		this.appliedRenderScale = scale;
		this.sizeDrawing(
			window.innerWidth,
			window.innerHeight,
			Math.min(window.devicePixelRatio, 2) * scale,
		);
	}

	/**
	 * Size every drawing surface to `w` x `h` CSS pixels at `ratio`.
	 *
	 * `onResize` is the window's caller and `capturePostcardFrame` (#406) the
	 * other: a postcard is drawn at one canonical size whatever the window is,
	 * because the field of view is vertical and the aspect decides what it
	 * covers. **`updateStyle` is false**, so the canvas keeps its CSS size while
	 * the buffer is briefly another one — a postcard drawn between two frames
	 * never shows on the page.
	 */
	private sizeDrawing(w: number, h: number, ratio: number) {
		this.renderer.setPixelRatio(ratio);
		this.composer.setPixelRatio(ratio);
		for (const cam of [
			this.backdropCamera,
			this.farCamera,
			this.approachCamera,
			this.nearCamera,
			this.cabinCamera,
		]) {
			cam.aspect = w / h;
			cam.updateProjectionMatrix();
		}
		// #207's bands are in **CSS** pixels, so this is the CSS height and not
		// the drawing buffer's — see `relief-bands.ts` for why a resolution
		// setting must not be able to change what the surface looks like. Every
		// camera shares one field of view, so one focal length serves all four.
		this.focalPx = focalPx(h, this.nearCamera.fov);
		this.renderer.setSize(w, h, false);
		this.renderer.domElement.style.width = `${window.innerWidth}px`;
		this.renderer.domElement.style.height = `${window.innerHeight}px`;
		this.composer.setSize(w, h);
		// **After** the composer, not before. `EffectComposer.setSize` calls
		// `setSize` on every pass it holds, so bloom's own resolution has to be
		// re-applied afterwards or it is immediately overwritten with the full
		// drawing buffer — which is what the first version of this did, and the
		// mip chain went on being built at 451x321, 113x81, 57x41.
		const bloom = bloomResolution();
		this.bloomPass?.setSize(bloom.x, bloom.y);
		// **The same trap, and it is why this line is here rather than absent.**
		// `EffectComposer.setSize` calls `setSize` on every pass it holds, so an
		// AO pass sized at construction is resized to the full drawing buffer by
		// the first resize — and boot calls `onResize` once, so it would never
		// have run at a half in the first place.
		const ao = aoResolution(ratio);
		this.gtaoPass?.setSize(ao.x, ao.y);
		this.starMaterial.uniforms.uPixelScale.value =
			this.renderer.domElement.height * STAR_PIXEL_SCALE;
		this.starMaterial.uniforms.uCorePx.value = this.canvasStarCorePx();
	}

	/** #719: the star core's diameter in pixels (`starCorePx` in backdrop.ts). */
	private canvasStarCorePx(): number {
		return starCorePx(this.renderer.domElement.height);
	}
}

forwardFlightLeg(Game.prototype);

/**
 * Draw E9's name onto a station's shields (**E10**).
 *
 * The pixels half of the split `station-mesh.ts` makes: that module is
 * headless-tested and contains no `document` reference, so it builds the quads
 * and this fills them. A `CanvasTexture` there would force the
 * `typeof document !== "undefined"` branch `station-visuals.ts` names as the
 * failure mode — the branch that ships to players would be the one no test ever
 * takes.
 *
 * One canvas shared by a station's two plates: they carry the same name, and
 * the mouth plate and the interior one are never seen at once.
 */
function paintNameplates(mesh: StationMesh, name: string) {
	const canvas = document.createElement("canvas");
	canvas.width = 1024;
	canvas.height = 256;
	const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
	ctx.fillStyle = "#05070a";
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	// A lit sign against a dark plate: the same warm amber the aperture bars
	// around it use, so the shield reads as part of the docking face rather than
	// as a label pasted onto it.
	ctx.fillStyle = "#ffb347";
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	// **Fitted, not a fixed size.** Digram names run from two to eight characters;
	// fitting still makes this safe if the vocabulary is widened later, and a fixed size cut long names
	// off mid-word — which is what a look at the frame showed, and what no
	// pixel-difference check would ever have reported: a clipped sign still
	// contributes exactly as much ink as a whole one.
	const text = name.toUpperCase();
	const margin = canvas.width * 0.06;
	let size = 132;
	ctx.font = `bold ${size}px Menlo, monospace`;
	const width = ctx.measureText(text).width;
	if (width > canvas.width - margin * 2) {
		size = Math.floor((size * (canvas.width - margin * 2)) / width);
		ctx.font = `bold ${size}px Menlo, monospace`;
	}
	ctx.fillText(text, canvas.width / 2, canvas.height / 2);
	const texture = new THREE.CanvasTexture(canvas);
	texture.colorSpace = THREE.SRGBColorSpace;
	for (const plate of mesh.nameplates) {
		const material = plate.material as THREE.MeshBasicMaterial;
		material.map = texture;
		// Built at zero so a station drawn before its texture arrives shows no
		// shield rather than a blank white one; this is where it lights up.
		material.opacity = 1;
		material.needsUpdate = true;
	}
}

/**
 * The size the bloom chain works at: half the window, quantised to a multiple
 * of 32, and independent of the device pixel ratio.
 *
 * **Divisible by 32, because the chain halves five times.** `UnrealBloomPass`
 * builds five mip levels by repeatedly halving its resolution. An odd width
 * rounds, so the blur of a level samples a footprint its target does not cover,
 * and
 * the outermost row or column of a coarse mip can be left holding whatever was
 * in that memory. On a coarse mip one texel is a large block of the screen —
 * which is the size and shape of the artefact the principal reported, and it
 * would depend on the window size, which is why it appeared on one display and
 * not the other.
 *
 * **Independent of the ratio, because bloom is a blur.** Running the chain over
 * four times as many pixels on a retina panel buys nothing visible: the result
 * is a wide, soft glow either way. This is the one pass where resolution is
 * close to free to give up.
 *
 * That is about the chain's *own* size and says nothing about its input. The
 * resolution setting shrinks the frame bloom reads, and the principal observed
 * the cockpit's glow thinning as it does — fine highlights are averaged away
 * before they can pass the brightness threshold, so fewer of them bloom at all.
 * The two are not in tension: this pass is cheap to shrink, and what it is
 * given still matters. `settings.ts` tells the player the second half, which is
 * the half they can see.
 *
 * Both of those are claims about a machine I cannot see. And the saving is not
 * certain either, which an earlier version of this said it was: switching bloom
 * off entirely moved terran by nothing measurable, so quartering its pixel
 * count cannot be relied on to move it more. The measurement that would settle
 * that was never taken. What *is* established is that the artefact is bloom's,
 * because switching bloom off removes it, and that a whole mip chain is the
 * right shape whether or not it is faster.
 */
/**
 * The ambient-occlusion pass's own size, as `bloomResolution` is bloom's.
 *
 * A fraction of the **drawing buffer**, which is why the ratio is an argument
 * rather than read here: it follows the device pixel ratio *and* the player's
 * `renderScale`, the way every other per-fragment cost does. Sized off
 * `window.innerWidth` alone the pass would run at a quarter of its intended
 * share on a retina panel. The fraction and the measurements behind it live in
 * `occlusion.ts`.
 *
 * Floored at one pixel rather than at bloom's 32: this pass builds no mip
 * chain, so there is no halving for an odd size to break.
 */
function aoResolution(pixelRatio: number) {
	return new THREE.Vector2(window.innerWidth, window.innerHeight)
		.multiplyScalar(pixelRatio * OCCLUSION.ao.resolutionScale)
		.round()
		.max(new THREE.Vector2(1, 1));
}

function bloomResolution() {
	// A multiple of 32, not merely even: the chain halves five times, so only a
	// starting size divisible by 2^5 keeps every level whole. Rounding to even
	// was the first attempt and left 225, 113, 57, 29, 15 across the widths.
	const quantised = (n: number) => Math.max(32, Math.round(n / 32) * 32);
	return new THREE.Vector2(
		quantised(window.innerWidth / 2),
		quantised(window.innerHeight / 2),
	);
}

/** Sim seconds as `h:mm:ss`. The clock is authoritative for body positions
 *  (spec §7.3), so it is worth being able to read it off the screen. */
function clock(seconds: number): string {
	const s = Math.floor(seconds);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

/**
 * `?seed=` when it is usable, and `null` when it is absent or not a number —
 * which is what `?seed`'s set-aside and New game's pre-fill ask (§11.6). A
 * random seed standing in for an unusable one would set a Commander aside for a
 * world nobody asked for.
 *
 * The emptiness test cannot be dropped in favour of `Number()` alone:
 * `Number("")` and `Number("   ")` are both 0, so `?seed=` would pin world 0
 * rather than reject the request.
 */
function querySeed(): number | null {
	const raw = new URLSearchParams(window.location.search).get("seed");
	if (raw === null) return null;
	const pinned = Number(raw);
	if (raw.trim() !== "" && Number.isFinite(pinned))
		return Math.abs(Math.trunc(pinned)) >>> 0;
	console.warn(`[seelite] ignoring unusable ?seed=${JSON.stringify(raw)}`);
	return null;
}

// Any family the workbench knows — `ship` (#35) or `station` (#56). The gate
// is presence rather than a name comparison, so adding a third family is one
// edit in `model-viewer.ts` rather than two files' worth; the workbench itself
// mounts nothing for a name it does not recognise.
// A frame-rate readout, on `?fps` and on nothing else — `fps-meter.ts` carries
// the reason it is gated. It mounts before whichever surface is about to be
// built, because what it measures is the page's frame loop rather than any one
// of them.
// One parse for every gate below, rather than one per instrument: the boot
// surface was building a fresh `URLSearchParams` three times in as many
// branches.
const query = new URLSearchParams(window.location.search);

if (query.has("fps")) {
	const { mountFpsMeter } = await import("./fps-meter");
	mountFpsMeter();
}

const postcard = isPostcardFragment(window.location.hash)
	? decodePostcard(window.location.hash)
	: null;

if (postcard) {
	// **The postcard viewer (#406), first in the chain** because `entry.ts`
	// routes a postcard fragment here whatever else the URL carries, and the
	// viewer is the read-only page. `entry.ts` already refused a bad recipe;
	// this parse is the same function on the same string, and a refusal here
	// means the two disagree, which is a bug worth a stack rather than a page.
	//
	// **No catalog, no backend, no lock, no store** — none of them is even
	// constructed, so there is nothing to attach and nothing to flush. The
	// `Game` is built on the recipe's arm, which installs no input listeners
	// and starts no loop; the viewer draws its one card on demand.
	if (!postcard.ok)
		throw new Error(
			`postcard: entry accepted a refused recipe (${postcard.reason})`,
		);
	const frameWorld = restoreWorld(
		postcard.recipe.seed,
		postcard.recipe.galaxy,
		postcard.recipe.system,
		postcard.recipe.timeS,
	);
	const contentsFor = (index: number) =>
		generateContents(frameWorld.galaxy.systems.find((r) => r.index === index)!);
	await requireModels(
		systemModelIds(
			frameWorld.system,
			trafficRosterHulls(
				frameWorld.galaxy,
				postcard.recipe.system,
				contentsFor,
			),
			"courier",
		),
		loadingPanel("postcard models"),
	);
	const game = new Game(postcard.recipe.seed, null, null, postcard.recipe);
	installedGame = game;
	await game.modelInstalled("interiors");
	// A postcard of a field draws its rocks, not its points.
	await game.modelInstalled("asteroids");
	await game.whenSkyReady();
	game.clockHeld = true;
	(window as unknown as { __seelite: Game }).__seelite = game;
	const { mountPostcardViewer } = await import("./postcard-viewer");
	mountPostcardViewer(game, postcard.recipe);
} else if (query.has("model-viewer")) {
	if (query.get("model-viewer") === "station") {
		// The station workbench draws the authored shipyards (node #818),
		// refineries (node #819) and outposts (nodes #1031, #1032).
		const { shipyardModelLoaders } = await import("./shipyard-flight");
		const { refineryModelLoaders } = await import("./refinery-flight");
		const { outpostModelLoaders } = await import("./outpost-flight");
		await (await import("./coriolis-flight")).prepareCoriolisPage([
			...shipyardModelLoaders,
			...refineryModelLoaders,
			...outpostModelLoaders,
		]);
	}
	// The ship workbench draws every variant: the courier the game flies
	// (node #812), the authored `miner/b` (node #815) and the tug (node #814).
	else if (query.get("model-viewer") === "ship") {
		const { prepareCourierHullModel } = await import("./courier-hull");
		const { prepareTugHullModel } = await import("./tug-hull");
		const { prepareLongwallModel } = await import("./longwall-model");
		const { preparePorterModel } = await import("./porter-model");
		const { prepareVoyagerHullModel } = await import("./voyager-hull");
		const { prepareInterceptorHullModel } = await import("./interceptor-hull");
		await (await import("./coriolis-flight")).prepareCoriolisPage([
			prepareCourierHullModel,
			prepareTugHullModel,
			(p) => prepareLongwallModel(p, { posableStruts: true }),
			preparePorterModel,
			prepareVoyagerHullModel,
			prepareInterceptorHullModel,
		]);
	}
	const { mountModelViewer } = await import("./model-viewer");
	mountModelViewer();
	// The workbench owns an isolated render loop, so no live simulation is built
	// behind it. It is a visual asset tool rather than a second game mode.
} else if (query.has("music-lab")) {
	// #548's listening surface: the director and synth with no game behind
	// them, for the principal's ear. No world, no render loop.
	const { mountMusicLab } = await import("./music-lab");
	mountMusicLab();
} else if (query.has("strings-lab")) {
	// #547 D15: every strings knob as a slider, on the real synth. No world.
	const { mountStringsLab } = await import("./strings-lab");
	mountStringsLab();
} else if (query.has("voice-lab")) {
	// The voice prototype's listening surface: the formant synthesiser and the
	// radio, with no game behind them.
	const { mountVoiceLab } = await import("./voice-lab");
	mountVoiceLab();
} else if (query.has("hud-gallery")) {
	const { mountStateGallery } = await import("./state-gallery");
	mountStateGallery();
	// The gallery owns its own Three.js scene. Do not build the live game behind
	// it: that would leave two hidden render loops spending CPU and GPU.
} else if (query.has("galaxy-map")) {
	// #11's chart workbench. Its own scene, like every other surface in this
	// chain, and no live game behind it: the map draws a generated galaxy from
	// `galaxy.ts` directly and needs no simulation at all.
	const { mountGalaxyMap } = await import("./galaxy-map");
	mountGalaxyMap();
} else if (query.has("planet-prototype")) {
	// After `hud-gallery`, not before it: this branch is a disposable study, and
	// a disposable route should not outrank a durable one when both flags are on
	// the URL. Same reason it owns its own scene — no live game behind it.
	const { mountPlanetPrototype } = await import("./planet-prototype");
	mountPlanetPrototype();
} else {
	// #89's store and §11's boot around it. The load is a constructor arm
	// rather than a method (see `Game`'s constructor), so the save has to be
	// read first — which is why this boot awaits IndexedDB rather than handing
	// the game a store to fill in later.
	//
	// **The decisions are `commander-flow.ts`'s, and this block carries them
	// out.** This file cannot run under bun, so the one-shot continue, the
	// pending new game, the pointer's fallback and `?seed`'s set-aside live
	// where `tests/commander-flow.test.ts` reaches them. What is left here is
	// what only a page has: the `Game`, the held clock, `pagehide` and the
	// reload.
	//
	// **A failure to open or parse never blocks the boot.** D9: the player is
	// told which Commander failed and why, the bad record is left exactly where
	// it is so it can still be exported, and the game starts fresh rather than
	// refusing to start at all.
	//
	// **An explicit `?seed=` outranks a save under `?boot=direct`, and it does
	// not delete one.** Once any save existed at an origin, every later
	// `?seed=N` visit booted somebody else's galaxy with nothing said, so a
	// direct boot sets the Commander aside. Without direct the overlay asks
	// which world is wanted, and the seed only pre-fills New game (§11.6).
	// Open the Commander overlay before requesting the selected boot models.
	// **One relay for the download (#833)**: it starts on the full-screen panel,
	// and moves into the overlay once the plan says it opens.
	//
	const loadingPanelView = loadingPanel("game");
	const loading = loadRelay((state) => {
		if (state.kind === "failed") deathFrameView.clear();
		loadingPanelView(state);
	});
	const boot = bootMode(query);
	// **A pinned system writes nothing, and the plan is what says so** (§11.6,
	// #432). Where the permission is computed and why it is the boot's rather than
	// the URL's is that section's; what is specific here is that this file reads
	// one field instead of re-deriving it from one of the permission's two causes.
	// Read once, like the seed below: an unusable value warns as it is read.
	const askedSystem = querySystem(query);
	// **One Commander catalog since #437**, and one offer source since #411.
	// The fixture trial used to get its own IndexedDB database and lock prefix
	// on top of a save encoding the normal catalog refused; both are gone.
	//
	// The flagged trial is retired with the fixtures it gated, so there is no
	// longer a session that can pay a fixture reward into an ordinary
	// Commander. A DEV journal written while it existed carries
	// `evidence[].source === "ui-fixture"` and is refused by name on load
	// (`requests.ts`), rather than being dropped.
	const saveBackend = indexedDbSaveBackend(indexedDB);
	const saveLocks = webSlotLocks(navigator.locks);
	// Read once: an unusable `?seed` warns as it is read.
	const askedSeed = querySeed();
	const catalog = new CommanderCatalog({
		backend: saveBackend,
		locks: saveLocks,
	});
	let plan = await planBoot({
		catalog,
		backend: saveBackend,
		boot,
		noSave: query.has("no-save"),
		querySeed: askedSeed,
		pinnedSystem: askedSystem,
	});
	for (const line of [plan.fault, plan.notice])
		if (line !== null) console.warn(`save: ${line}`);
	// **Inside the same fallback as the parse.** The comment above promises a
	// failure never blocks the boot, and for a round `new Game(seed, loaded)`
	// sat outside the guard: a record that parsed and then would not restore
	// threw at module scope and the page did not boot at all. The bounds in
	// `parseCommander` close the known route in; this closes the class.
	// **#833: a player boot opens the overlay during the download.** Its options
	// reach the `Game` only through `gate`, which opens once the build is done:
	// a choice made before then waits there, and the overlay draws the download
	// meanwhile (`loading`). A direct or one-shot boot mounts it after the
	// build, as it always did.
	const gate = new GameGate<Game>();
	/** The Commander this tab's store writes, once one is attached. */
	let attachedSlot: string | null = null;
	let openAtBoot = overlayBeforeModels(plan);
	/** The loaded record would not build a game, so the plan was refaulted. */
	let restoreFaulted = false;
	let askVoice = false;
	// Before the `Game`, the voice question reads and writes a store over the
	// same `localStorage`; the `Game`'s own store reads the answer when it is
	// built, and starts the voice itself if it was Download (`applied.voice`).
	let earlySettings: SettingsStore | undefined;
	let earlyNeural: NeuralVoice | undefined;
	const settingsNow = () =>
		gate.current?.settings ?? (earlySettings ??= new SettingsStore());
	// The overlay's footer, its close and the save-fault badge name one key.
	// It reads the layout in force each time, through the `Game` once it is
	// built; before that the overlay is not running, so nothing closes it and
	// its footer names no key.
	const commanderKey: OwnKey = {
		names: () => gate.current?.ownKey("system.commander").names() ?? [],
		reaches: (e) =>
			gate.current?.ownKey("system.commander").reaches(e) ?? false,
	};
	const overlayBoot = () => ({
		slot: plan.slot,
		canContinue: plan.canContinue,
		pendingName: plan.pending?.name ?? null,
		fault: plan.fault,
		faultSlot: plan.faultSlot,
		notice: plan.notice,
		seedPrefill: plan.seedPrefill,
	});
	let bootPieceAsked = false;
	const sessionStore = () => {
		try {
			return window.sessionStorage;
		} catch {
			return null;
		}
	};
	const bootMark = takeBootMark(sessionStore());
	const reloadWith = (mark: Exclude<BootMark, null>) => {
		leaveBootMark(sessionStore(), mark);
		window.location.reload();
	};
	const mountOverlay = (): CommanderOverlayHandle => {
		if (openAtBoot) deathFrameView.clear();
		// #604: whether to download the natural voice, asked on the Commander
		// screen at boot while the row says Ask — and under `?voices=ask` on a
		// direct boot as well, which is how a probe reaches the question.
		askVoice =
			VOICE_ARMS.engine === "setting" &&
			settingsNow().value.voice === "ask" &&
			(openAtBoot || VOICE_ARMS.ask);
		return mountCommanderOverlay({
			catalog: plan.writesNothing ? null : catalog,
			switcher: plan.writesNothing
				? null
				: new CommanderSwitch({
						catalog,
						store: () => gate.current?.saveStore ?? null,
						// #833: a switch chosen during the download reloads once the
						// models are in. A reload mid-download would start them over;
						// a finished one is cached under `public/_headers`' immutable
						// rule for `/assets/*` (#834). The overlay stays busy until then.
						reload: () =>
							gate.ready().then((game) => {
								reloadWith(game.dead ? "skip" : "owed");
							}),
					}),
			boot: overlayBoot(),
			openAtBoot,
			inPlay: () => attachedSlot,
			// The badge's own reader, so the two cannot disagree.
			fault: () => gate.current?.saveFaultText() ?? null,
			onContinue: async (slot) => {
				// #833: a Continue chosen during the download waits for the `Game`,
				// and the overlay shows the download meanwhile.
				const queued = gate.current === null;
				const game = await gate.ready();
				// **D9 holds for a Continue chosen before the build.** A record that
				// would not restore was set aside there, and attaching a store to it
				// would write over the only copy; the overlay has been replanned.
				if (queued) {
					const refusal = queuedContinueRefusal(plan);
					if (refusal !== null) return refusal;
				}
				// **A dead page never resumes** (#324, sage round 1). After a death
				// with nothing to restore, Continue reloads and the boot loads the
				// Commander from its save — unholding the clock here would fly a hull
				// at zero that can never die again. The store's own lock goes back
				// first, or the one-shot below is refused by this very tab.
				if (game.dead) {
					if (!plan.writesNothing) {
						game.saveStore?.release();
						try {
							await catalog.chooseCommander(slot);
						} catch (error) {
							return messageOf(error);
						}
					}
					reloadWith("skip");
					return null;
				}
				const fault = plan.writesNothing ? null : await attach(slot);
				if (fault === null) {
					await beginFirstDay(plan.writesNothing ? null : slot);
					game.clockHeld = false;
					if (!bootPieceAsked) {
						bootPieceAsked = true;
						if (bootPieceOwed({ wake: plan.wake, mark: bootMark, click: true }))
							game.cueBootPiece();
					}
				}
				return fault;
			},
			releaseHeldKeys: () => gate.current?.releaseHeldKeys(),
			ownKey: commanderKey,
			voiceQuestion: askVoice
				? {
						bytes: () =>
							(
								gate.current?.neural ?? (earlyNeural ??= new NeuralVoice())
							).downloadBytes(),
						// The answer is the row's: the settings subscription starts or
						// clears the voice. "Not now" leaves Ask, so it is asked again.
						answer: (a) => {
							if (a === "download") settingsNow().set("voice", "neural");
							else if (a === "no") settingsNow().set("voice", "formant");
						},
					}
				: null,
		});
	};
	const overlay = overlayBeforeModels(plan) ? mountOverlay() : null;
	if (overlay) loading.moveTo(overlay.loading);
	const worldSeed = plan.pending?.seed ?? askedSeed ?? randomSeed();
	const freshWorld = () =>
		askedSystem === null
			? makeWorld(worldSeed)
			: makeWorldAtSystem(worldSeed, askedSystem);
	const bootWorld = (() => {
		if (!plan.loaded) return freshWorld();
		try {
			return restoreWorld(
				plan.loaded.world.seed,
				plan.loaded.commander.galaxyIndex,
				plan.loaded.commander.systemIndex,
				plan.loaded.world.gameTime,
			);
		} catch {
			return freshWorld();
		} // Game reports the restore fault below.
	})();
	await requireModels(
		query.has("models-full")
			? ALL_MODELS
			: bootModelIds(bootWorld.system, plan.loaded?.commander.dockedAt ?? null),
		loading.view,
		true,
	);
	await nextPaint();
	let game: Game;
	try {
		game = new Game(worldSeed, plan.loaded, askedSystem);
	} catch (error) {
		// **Two failures reach here and only one of them is the save's.** With a
		// system asked for, `planBoot` returns before any record is read, so
		// `plan.loaded` is already `null` and nothing here came from a save: it
		// came from building the world at the named index. The retry below hands
		// that build the same index that just threw, and calls the cause "the
		// loaded save would not restore" — a wrong name on the one failure worth
		// reading. It escapes either way, so what is gained by saying it is that
		// the line above the stack names the thing that failed.
		if (plan.loaded === null) {
			console.error(`world: system ${askedSystem} would not build`, error);
			throw error;
		}
		console.error("save: the loaded save would not restore", error);
		plan = withRestoreFault(plan, error);
		restoreFaulted = true;
		await requireModels(
			bootModelIds(freshWorld().system, null),
			loading.view,
			true,
		);
		game = new Game(worldSeed, null, askedSystem);
	}
	// The world is built: the loading panel or the overlay's line goes.
	loading.view({ kind: "done" });
	// Held until a store is attached or the player chooses (§11.2 step 4).
	// Before the `interiors-full` wait: a probe boot that awaits the sliced
	// install must not let the sim run through it (#843).
	game.clockHeld = true;
	installedGame = game;
	game.startModelQueue();
	// Models adopted before construction already draw authored geometry.
	if (models.state("interiors") === "installed")
		await game.modelInstalled("interiors");
	// The full-set boot is settled before the first frame a probe reads.
	if (query.has("models-full")) await game.modelInstalled("asteroids");
	if (query.has("interiors-full")) await game.loadInteriorsAfterBoot();
	else void game.loadInteriorsAfterBoot();
	if (query.has("shipyards-full")) await game.loadShipyardsAfterBoot();
	else void game.loadShipyardsAfterBoot();
	if (query.has("refineries-full")) await game.loadRefineriesAfterBoot();
	else void game.loadRefineriesAfterBoot();
	if (query.has("outposts-full")) await game.loadOutpostsAfterBoot();
	else void game.loadOutpostsAfterBoot();
	game.saveFault = plan.fault;
	// **D9's one promise: the bad record is never overwritten**, and §11.2
	// step 5 extends it to every boot: no store is attached to a Commander
	// nobody chose. A store attached to a record that refused would write over
	// it on the first dirty event, and that record is the only copy of
	// whatever is left. So the boot attaches only on a plan with no fault, and
	// `attachCommander` wires a store only once its lock is held (§11.3).
	const attach = async (slot: string): Promise<string | null> => {
		const pending = pendingFor(plan, slot);
		const result = await attachCommander({
			slot,
			catalog,
			backend: saveBackend,
			bootRecord: plan.record,
			pending,
			makeStore: (name) =>
				new SaveStore({
					backend: saveBackend,
					locks: saveLocks,
					slot: name,
					schedule: (fn, ms) => {
						const id = window.setTimeout(fn, ms);
						return () => window.clearTimeout(id);
					},
					current: () => game.saveEnvelope(),
					// A debounced write has no caller to reject to. The store raises
					// the badge at `SAVE_RETRY_LIMIT` (§11.5); this is the log line.
					// **Not `saveFault`**: one field written by every failure named a
					// write that had since landed (sage, #311 round 1).
					onWriteFailed: (error, consecutive) => {
						if (consecutive === 1 || consecutive >= SAVE_RETRY_LIMIT)
							console.error(`save: ${writeFault(consecutive, error)}`, error);
					},
				}),
			onHeld: (store) => {
				game.saveStore = store;
				attachedSlot = slot;
				// D4's quit flush. `pagehide` and not `beforeunload`: the latter
				// does not fire on a mobile tab kill, and a persisted page is
				// frozen rather than gone. **There is no death flush beside it** —
				// #89 leaves that window open deliberately.
				window.addEventListener("pagehide", () => game.saveFlush("quit"));
				// **Chosen at new game, and only at new game** (#89's D7).
				// **After the store, not before it**: `choosePermadeath` marks the save
				// dirty, and with no store the mark is dropped.
				if (permadeathAtAttach(plan, slot, query.has("permadeath")))
					game.choosePermadeath();
			},
		});
		if (result.stale) {
			// **Another tab saved this Commander after this page read it.** The game
			// on this page is the older world, so it is not continued: the reload
			// builds the game from the save, and the one-shot skips the overlay the
			// player just answered. `attachCommander` gave the lock back first.
			try {
				await catalog.chooseCommander(slot);
			} catch (error) {
				return messageOf(error);
			}
			reloadWith("owed");
			return new Promise<never>(() => {});
		}
		// Every result, not only a fault: a lock fault from a one-shot boot is
		// stale once a later Continue attaches.
		game.saveFault = result.fault;
		if (result.fault !== null) console.warn(`save: ${result.fault}`);
		return result.attached ? null : result.fault;
	};
	game.onDeath = async (cause, destruction) => {
		const store = game.saveStore;
		const slot = attachedSlot;
		const startedAt = Date.now();
		const destructionLine = destruction
			? destructionText(destruction)
			: undefined;
		const preliminary = {
			lines: deathFrame(cause, "unsaved", destructionLine).lines,
			startedAt,
		};
		const sequence = game
			.beginDeathSequence(destruction, cause)
			.then(() => deathFrameView.show(preliminary));
		game.releaseHeldKeys();
		let outcome: DeathFrameOutcome = "unsaved";
		try {
			const commander = game.commanderRecord();
			const restored =
				store && slot
					? await store.revertToLastDocked(
							commander,
							cause,
							game.deathFrameId(),
							destruction,
						)
					: null;
			if (restored && slot) {
				await catalog.chooseCommander(slot);
				outcome = "restored";
			} else if (!plan.writesNothing && commander.permadeath) {
				outcome = "permadeath";
			}
		} catch (error) {
			console.error("save: the last dock could not be restored", error);
			game.saveFault = messageOf(error);
			outcome = { fault: game.saveFault };
		}
		const presentation = deathFrame(cause, outcome, destructionLine);
		const carried = { lines: presentation.lines, startedAt: Date.now() };
		if (presentation.action === "reload")
			leaveDeathFrame(deathFrameSessionStore(), { ...carried, unseen: true });
		game.deathWriteSettled = true;
		await sequence;
		carried.startedAt = Date.now();
		deathFrameView.show(carried);
		if (presentation.action === "reload") {
			leaveDeathFrame(deathFrameSessionStore(), carried);
			await nextPaint();
			reloadWith("skip");
			return;
		}
		deathFrameView.waitForPress(() => game.commanderOverlay?.open());
	};
	// #408 D1 and D4: a guided new game is docked at its home station before the
	// clock runs — since #535 by the opening's flight, watched or skipped. **After the attach**, so that dock's flush writes the new
	// Commander's `lastDocked`. Once per page: Continue on the overlay also
	// attaches, and a game already flown is not a new game.
	let firstDayBegun = false;
	const beginFirstDay = async (slot: string | null) => {
		if (firstDayBegun) return;
		firstDayBegun = true;
		// The principal's ruling on #535: a guided commander saved mid-opening —
		// in flight, never docked — flies the rest of it on load, skipped, so a
		// guided start still docks. Before the clock runs, as the opening does.
		if (plan.loaded !== null) {
			if (slot === null) return;
			// Node #658, building #293: a docked save re-enters its station
			// through the protocol, before the clock runs for the pilot. After
			// the store attaches, so its dock flush writes `lastDocked`. A death
			// restore (#654) goes through this same arm.
			if (plan.loaded.commander.dockedAt !== null) {
				if (!game.restoreDockedAt(plan.loaded.commander.dockedAt))
					console.warn("docked restore failed; resuming in flight");
				// What the death took, said where the pilot wakes (node #704).
				// After the restore, so a docked wake is on the console.
				if (plan.wake) game.showWake(plan.wake);
				game.sayScoopNotice();
				return;
			}
			if (plan.wake) game.showWake(plan.wake);
			const commander = {
				firstDay: game.firstDay,
				docked: game.dockPhase === "docked",
			};
			// Only a commander the rule could owe the rest is worth the storage
			// read; every other load skips it (sage round 1 on #536).
			if (!openingOwedOnLoad({ ...commander, hasLastDocked: false })) return;
			let hasLastDocked = true;
			try {
				hasLastDocked = (await saveBackend.read(slot, "lastDocked")) !== null;
			} catch {
				// Unreadable is not absent: leave the commander where it is.
			}
			if (openingOwedOnLoad({ ...commander, hasLastDocked }))
				game.beginOpening("guided", false, plan.loaded.commander.flight.regime);
			return;
		}
		const firstDay = firstDayAtBoot(plan, slot, query.has("guided"));
		if (firstDay === "guided") game.chooseFirstDay("guided");
		// #535: the opening replaces D1's placement. It flies the ship in —
		// watched by a player, skipped under `?boot=direct` — and falls back to
		// `startDockedAtHome` when it cannot (#530 D6).
		const opening = openingAtBoot({
			firstDay,
			direct: plan.mode === "direct",
			pinnedSystem: askedSystem !== null,
			cinematic: query.has("cinematic"),
		});
		if (!opening) return;
		game.beginOpening(opening.kind, opening.watched);
		// `?cinematic=held`: the strip's start — held on its first frame
		// before any frame has run, so `holdOpening` lands on the same step
		// every capture.
		// Only a run that exists can be held: a guided system with no trade
		// station falls back at once and never starts one (sage round 3 on #536).
		if (
			opening.watched &&
			query.get("cinematic") === "held" &&
			game.openingActive
		)
			game.holdOpening("forming", 0);
	};
	if (plan.mode === "direct") {
		// `plan.writesNothing`, not `?no-save` read off the URL: two things make a
		// boot write nothing, and the shell that attaches a store has to read the
		// plan's answer rather than re-derive it from one of the two causes.
		if (!plan.writesNothing && plan.fault === null) await attach(plan.slot);
		await beginFirstDay(plan.writesNothing ? null : plan.slot);
		if (query.get("coriolis-start") === "approach" && plan.writesNothing) {
			game.startIndustrialTrial();
		}
		game.clockHeld = false;
	} else if (plan.mode === "continue") {
		// §11.3: a one-shot whose Commander another tab took in the meantime is
		// discarded, and the overlay opens with that fault.
		const fault = await attach(plan.slot);
		if (fault === null) {
			await beginFirstDay(plan.slot);
			game.clockHeld = false;
			if (bootPieceOwed({ wake: plan.wake, mark: bootMark, click: false }))
				game.cueBootPiece();
		} else {
			plan = withLockFault(plan, fault);
			openAtBoot = true;
		}
	}
	// **Opened here, after every closure it reaches is declared** (#833): a
	// choice the early overlay queued runs on this `Game` once this block
	// yields, after the replan. Before the late mount, so a late overlay's
	// voice answer reaches the `Game`'s own settings store.
	gate.open(game);
	game.commanderOverlay = overlay ?? mountOverlay();
	if (overlay && restoreFaulted) overlay.replan(overlayBoot());
	if (askVoice && !openAtBoot) game.commanderOverlay.open();
	deathFrameView.finishBoot(
		game.dockPhase === "docked",
		game.commanderOverlay.isOpen(),
	);
	game.saveBadge = mountSaveBadge(
		() => game.commanderOverlay?.open(),
		commanderKey.names,
	);
	// The handle probes and the browser console reach the game through. Everything
	// a probe needs to assert on has to be reachable from here, or the probe ends
	// up asserting on pixels for want of a number.
	(window as unknown as { __seelite: Game }).__seelite = game;
	if (import.meta.env.DEV && query.has("nebula-look")) {
		const id = Number(query.get("nebula-look"));
		const cloud = generateNebulae(
			game.world.seed,
			game.world.galaxy.index,
		).find((c) => c.id === id);
		if (cloud) {
			const bearing = nebulaView(cloud, game.world.system.record).bearing;
			if (bearing)
				game.orientation.setFromUnitVectors(
					new THREE.Vector3(0, 0, -1),
					new THREE.Vector3(bearing.x, bearing.y, bearing.z),
				);
		}
	}

	// Read off the page by `scripts/probe-save.mjs` rather than restated there:
	// a probe with its own copy of the debounce goes falsely red the day the
	// module moves it.
	// The voice's lines and its routing, for `measure-neural-voice.mjs`
	// (#604), which runs against a built page as well, where there is no
	// `/src` to import them from.
	(
		window as unknown as {
			__seelite: { voiceKit: Record<string, unknown> };
		}
	).__seelite.voiceKit = {
		lines: COMMS_LINES,
		role: NEURAL_ROLE,
		speakerVoice,
		renderLine,
		sayLine,
	};
	(
		window as unknown as {
			__seelite: { save: Record<string, unknown> };
		}
	).__seelite.save = {
		debounceMs: SAVE_DEBOUNCE_MS,
		retryLimit: SAVE_RETRY_LIMIT,
		dbName: SAVE_DB_NAME,
		dbVersion: SAVE_DB_VERSION,
		storeName: SAVE_STORE_NAME,
		pointerStoreName: SAVE_POINTER_STORE_NAME,
		blockedMessage: SAVE_BLOCKED_MESSAGE,
		closedMessage: SAVE_CLOSED_MESSAGE,
		defaultSlot: DEFAULT_SLOT,
		backend: saveBackend,
		// The module function, not a method on the game: a probe that wants a
		// blob at a chosen size needs the serializer, and adding a "give me a
		// big save" method to `Game` would be production state existing for one
		// caller.
		serialize: serializeSave,
	};
	// The spread's own law, for `probe-station-console.mjs`. The shared helper, not an
	// inline assignment: the designer gallery renders a market too and the probe visits
	// both, so the hook has to exist on both entries.
	exposeMarketLaw();
	// The boot mode this page read (#306, `persistent-world-state.md` §11.6).
	// Exposed so `probe-boot.mjs` can show that `gameUrl`'s `?boot=direct`
	// reached the page rather than being assumed to.
	(window as unknown as { __seelite: { boot: BootMode } }).__seelite.boot =
		boot;
	// The Commander boot as the plan decided it, and the overlay's handle, for
	// `probe-commander.mjs` — read off the page rather than inferred from the DOM.
	// **Not `commander`**: `__seelite` is the `Game`, and that name is its
	// commerce state, which a handle assigned over it would silently replace.
	(
		window as unknown as {
			__seelite: { commanderBoot: Record<string, unknown> };
		}
	).__seelite.commanderBoot = {
		key: COMMANDER_KEY,
		mode: plan.mode,
		slot: plan.slot,
		fault: plan.fault,
		overlay: game.commanderOverlay,
		catalog,
		attached: () => attachedSlot,
		clockHeld: () => game.clockHeld,
	};

	// `?perf` mounts the cost-attribution panel — live switches for bloom, the
	// two shells, the surface shader and the crater path, so a body can be flown
	// to once and the terms toggled in place rather than compared across two
	// reloads from two positions.
	//
	// Here rather than beside the other query gates above, and that is not
	// tidiness: the panel walks the game's scenes, so it has to be mounted after
	// the game exists. Gated first, so nothing is imported when it is not asked
	// for.
	// The settings screen is a player-facing feature, so it is not gated.
	// The rebind modal (#369 D9). It is a player-facing feature and is not
	// gated; it is imported beside the settings screen because it is the other
	// half of D12's bootstrap — the tab's door opens one of these two.
	import("./capture-modal").then(({ mountCaptureModal }) => {
		game.captureModal = mountCaptureModal(
			() => game.layoutInForce(),
			() => game.controlsNow(),
			(layout) => game.commitLayout(layout),
		);
	});
	// The Postcard screen (#406). Player-facing and not gated, and imported on
	// demand beside settings for the same reason: nothing of it is needed until
	// the key is pressed.
	import("./postcard-panel").then(({ mountPostcardPanel }) => {
		game.postcardPanel = mountPostcardPanel({
			source: game,
			view: () => game.view,
			holdClock: () => {
				const held = game.clockHeld;
				game.clockHeld = true;
				return () => {
					game.clockHeld = held;
				};
			},
			releaseHeldKeys: () => game.releaseHeldKeys(),
			ownKey: game.ownKey("system.postcard"),
		});
	});
	import("./settings-panel").then(({ mountSettingsPanel }) => {
		// Held on the game so the pad can drive the cursor the screen already
		// has (#283). The screen keeps owning the keyboard in the capture phase;
		// this is a second way in rather than a replacement.
		game.settingsPanel = mountSettingsPanel(
			game.settings,
			game.ownKey("system.settings"),
			() => game.releaseHeldKeys(),
			// What the antialiasing row is *actually* rendering at, when the GPU
			// grants less than the player asked for (#200). Without this the row
			// reads "4x" on a machine giving 2x or none, which is a setting that
			// lies about itself — and the clamp exists precisely because the
			// alternative to granting less is a black frame.
			(key, value) => {
				// #352's Auto shares this column with #200's antialiasing, and
				// for the same reason: a row that says "Auto" and nothing else
				// is a setting that will not tell the player what it did. The
				// rung is the answer to the question they are asking when they
				// open this screen over a planet.
				if (key === "renderScale" && value === "auto") {
					const diagnostics = game.adaptiveDiagnostics();
					if (!diagnostics) return null;
					return `${Math.round(diagnostics.scale * 100)}% now`;
				}
				if (key !== "antialias" || value === 0) return null;
				const got = grantedSamples(game.renderer, value as number);
				return got === value
					? null
					: got === 0
						? "unsupported here"
						: `${got}x here`;
			},
			// The keyboard layout (#639). Stored in the binding blob, not in
			// `game.settings`, so the row reads and steps it through the game.
			{
				label: "Keyboard layout",
				tab: "controls",
				value: () => LAYOUT_LABELS[game.layoutInForce().base],
				note: () => layoutChoiceNote(game.layoutInForce(), browserPlatform()),
				step: (direction) => {
					const at = LAYOUT_NAMES.indexOf(game.layoutInForce().base);
					const n = LAYOUT_NAMES.length;
					game.selectLayout(
						LAYOUT_NAMES[(at + direction + n) % n] as LayoutName,
					);
				},
			},
		);
	});

	if (query.has("perf"))
		import("./perf-panel").then(async ({ mountPerfPanel }) => {
			const attribution = await game.enableFrameAttribution();
			if (!attribution) return;
			const perf = mountPerfPanel({
				scenes: [game.nearScene, game.approachScene, game.farScene],
				bloom: game.bloom,
				bloomDefault: () => game.bloomDefault,
				attribution,
				occlusion: () => game.occlusionState,
				adaptive: () => game.adaptiveDiagnostics(),
			});
			if (!perf) return;
			// Held on the game so d-pad down can hand the pad to the instrument
			// and take it back (#283). `?perf` is the only route to one, so the
			// field is null for every player.
			game.perfPanel = perf;
			let tornDown = false;
			const teardown = (event: PageTransitionEvent) => {
				// A persisted page is frozen, not gone. Keep its diagnostic ownership
				// intact so it resumes with the rest of the BFCache document.
				if (event.persisted) return;
				if (tornDown) return;
				tornDown = true;
				perf.unmount();
				game.perfPanel = null;
				game.disableFrameAttribution();
			};
			window.addEventListener("pagehide", teardown);
		});
}

export type { Game };
