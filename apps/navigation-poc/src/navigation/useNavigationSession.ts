import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Speech from 'expo-speech';
import {
  computeDeadReckoningOnRoute,
  ETAEngine,
  VoiceTriggerEngine,
  type ETAResult,
  type LicenseStatus,
  type NavCoreOptions,
  type NavCoreState,
  type NavInstruction,
  type VoiceCue,
} from '@ingissa/navcore-core';
import { useNavCore } from '@ingissa/navcore-react-native';
import { TelemetryClient, attachNavCoreTelemetry } from '@ingissa/navcore-telemetry';
import {
  collectLicenseRuntimeDiagnostics,
  navCorePackageVersions,
} from './licenseRuntimeDiagnostics.ts';
import { startAtomicNavigationSession } from './atomicSessionStart.ts';
import type { Coordinate, LocationSample, NeutralRoute } from './types.ts';

const TUNNEL_PREDICTION_MAX_AGE_MS = 5_000;

function sameEta(left: ETAResult | null, right: ETAResult) {
  return left !== null
    && left.etaSeconds === right.etaSeconds
    && left.distanceRemainingM === right.distanceRemainingM
    && left.isReliable === right.isReliable;
}

export function useNavigationSession(
  route: NeutralRoute | null,
  location: LocationSample | null,
  externallyDriven = false,
  isNavigationActive = true,
  isDeadReckoningTestActive = false,
) {
  const instructions = useMemo<NavInstruction[]>(
    () =>
      (route?.instructions ?? []).map((instruction) => ({
        location: instruction.coordinate,
        geometryIndex: instruction.geometryIndex,
        text: instruction.text,
      })),
    [route],
  );

  const options = useMemo<NavCoreOptions>(
    () => ({
      // This reference POC is deliberately run with the SDK development mode
      // enabled. It unlocks the demonstrative Pro modules (voice, ETA and
      // dead reckoning) without embedding a commercial key in the sample app.
      isDev: process.env.EXPO_PUBLIC_NAVCORE_DEV_MODE === 'true',
      // Must match the `bid` claim in a Navcore Suite license. The default
      // mirrors app.json while allowing a white-label build to override it.
      applicationId: process.env.EXPO_PUBLIC_NAVCORE_APPLICATION_ID || 'com.ingissa.navcore.poc',
      ...(process.env.EXPO_PUBLIC_NAVCORE_LICENSE_KEY
        ? { licenseKey: process.env.EXPO_PUBLIC_NAVCORE_LICENSE_KEY }
        : {}),
    }),
    [],
  );

  const navigation = useNavCore({
    gpsCoord: externallyDriven ? null : location?.coordinate ?? null,
    gpsBearing: externallyDriven ? null : location?.bearing ?? null,
    gpsAccuracy: externallyDriven ? null : location?.accuracyMeters ?? null,
    gpsTimestamp: externallyDriven ? null : location?.timestamp ?? null,
    speed: location?.speedMetersPerSecond ?? 0,
    routeGeometry: route?.geometry ?? null,
    instructions,
    isNavigating: isNavigationActive && route !== null,
    options,
  });

  const etaEngineRef = useRef(new ETAEngine({ speedWindowSize: 8, fallbackSpeedMs: 6.94 }));
  const voiceEngineRef = useRef(new VoiceTriggerEngine({
    earlyTriggerMeters: 120,
    lateTriggerMeters: 20,
    reannounceMeters: 250,
  }));
  const [eta, setEta] = useState<ETAResult | null>(null);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [lastVoiceCue, setLastVoiceCue] = useState<VoiceCue | null>(null);
  const [tunnelPosition, setTunnelPosition] = useState<Coordinate | null>(null);
  const locationRef = useRef(location);
  locationRef.current = location;
  const tunnelAnchorRef = useRef<{
    coord: Coordinate;
    routeIndex: number;
    timestamp: number;
    speed: number;
    bearing: number;
  } | null>(null);

  useEffect(() => {
    etaEngineRef.current.reset();
    voiceEngineRef.current.setInstructions(instructions);
    setEta((current) => current === null ? current : null);
    setLastVoiceCue((current) => current === null ? current : null);
    setTunnelPosition(null);
    tunnelAnchorRef.current = null;
    Speech.stop();
  }, [instructions, route]);

  useEffect(() => {
    if (!isNavigationActive) {
      Speech.stop();
      return;
    }

    const onUpdate = (value: unknown) => {
      const state = value as NavCoreState;
      const nextEta = etaEngineRef.current.update(state);
      setEta((current) => sameEta(current, nextEta) ? current : nextEta);

      // VoiceTriggerEngine computes timing and deduplication; Expo Speech
      // performs actual native TTS delivery on the device.
      if (!voiceEnabled || state.isGpsStale || state.hasArrived) {
        return;
      }
      const cue = voiceEngineRef.current.update(state);
      if (!cue?.text) {
        return;
      }
      Speech.stop();
      Speech.speak(cue.text, {
        rate: cue.priority === 'urgent' ? 1.05 : 0.95,
        pitch: 1,
      });
      setLastVoiceCue(cue);
    };

    navigation.engine.on('update', onUpdate);
    return () => navigation.engine.off('update', onUpdate);
  }, [isNavigationActive, navigation.engine, voiceEnabled]);

  // Save the latest snapped GPS position as a possible test anchor. This does
  // not call NavCore.tick(), so it cannot alter routing or off-route state.
  useEffect(() => {
    const latestLocation = locationRef.current;
    const state = navigation.engine.getState();
    if (!isNavigationActive || !latestLocation || !state.snappedCoord) {
      return;
    }
    tunnelAnchorRef.current = {
      coord: [state.snappedCoord[0], state.snappedCoord[1]],
      routeIndex: state.progressIndex,
      timestamp: latestLocation.timestamp,
      speed: latestLocation.speedMetersPerSecond,
      bearing: state.bearing,
    };
    if (!isDeadReckoningTestActive) {
      setTunnelPosition((current) => current === null ? current : null);
    }
  }, [isDeadReckoningTestActive, isNavigationActive, location?.timestamp, navigation.engine]);

  // Dead reckoning is a manual, visual-only demonstration. It does not wait
  // for stale GPS, because replay timestamps are also used by rerouting.
  useEffect(() => {
    if (!isNavigationActive || !isDeadReckoningTestActive) {
      setTunnelPosition(null);
      return;
    }
    const anchor = tunnelAnchorRef.current;
    if (!anchor) {
      setTunnelPosition(null);
      return;
    }
    const testAnchor = {
      coord: anchor.coord,
      idx: anchor.routeIndex,
      ts: Date.now(),
      speed: anchor.speed,
      bearing: anchor.bearing,
    };
    const updateTunnelProjection = () => {
      const prediction = computeDeadReckoningOnRoute(
        testAnchor,
        testAnchor.speed,
        testAnchor.bearing,
        Date.now(),
        TUNNEL_PREDICTION_MAX_AGE_MS,
      );
      if (!prediction.isActive) {
        setTunnelPosition((current) => current === null ? current : null);
        return;
      }
      setTunnelPosition((current) => {
        if (current && Math.abs(current[0] - prediction.predictedCoord[0]) < 0.000001 && Math.abs(current[1] - prediction.predictedCoord[1]) < 0.000001) {
          return current;
        }
        return prediction.predictedCoord;
      });
    };
    updateTunnelProjection();
    const timer = setInterval(updateTunnelProjection, 250);
    return () => clearInterval(timer);
  }, [isDeadReckoningTestActive, isNavigationActive]);

  useEffect(() => {
    const enabled = process.env.EXPO_PUBLIC_NAVCORE_TELEMETRY_ENABLED !== 'false';
    const client = new TelemetryClient({
      enabled,
      endpoint: process.env.EXPO_PUBLIC_NAVCORE_TELEMETRY_ENDPOINT || 'https://navcore-license-server.vercel.app',
      applicationId: options.applicationId,
      licenseKey: options.licenseKey,
      environment: __DEV__ ? 'development' : 'production',
      platform:
        process.env.EXPO_OS === 'ios'
          ? 'ios'
          : process.env.EXPO_OS === 'android'
            ? 'android'
            : 'unknown',
      osVersion: '',
      sdkVersion: '2.1.0',
    });

    void client.start();
    const detach = attachNavCoreTelemetry(navigation.engine, client);

    return () => {
      detach();
      void client.shutdown();
    };
  }, [navigation.engine, options.applicationId, options.licenseKey]);

  const startAtomicSession = useCallback(
    (initialLocation: LocationSample) => {
      if (!route) {
        return Promise.reject(new Error('Cannot start navigation before a route is loaded.'));
      }
      return startAtomicNavigationSession(
        navigation.engine,
        route,
        instructions,
        initialLocation,
      );
    },
    [instructions, navigation.engine, route],
  );
  const startAtomicSessionFor = useCallback(
    (targetRoute: NeutralRoute, initialLocation: LocationSample) => {
      const targetInstructions: NavInstruction[] = targetRoute.instructions.map((instruction) => ({
        location: instruction.coordinate,
        geometryIndex: instruction.geometryIndex,
        text: instruction.text,
      }));
      return startAtomicNavigationSession(
        navigation.engine,
        targetRoute,
        targetInstructions,
        initialLocation,
      );
    },
    [navigation.engine],
  );

  const licenseManager = navigation.engine.getLicenseManager();
  const licenseKey = options.licenseKey;
  const [licenseStatus, setLicenseStatus] = useState(() => licenseManager.getStatus());
  const licenseValidationRef = useRef<{
    key: string;
    promise: Promise<LicenseStatus>;
  } | null>(null);
  const licenseManagerRef = useRef(licenseManager);
  licenseManagerRef.current = licenseManager;
  const configuredIsDev = options.isDev ?? false;
  const runtimeDiagnosticsEnabled =
    process.env.EXPO_PUBLIC_NAVCORE_LICENSE_DIAGNOSTICS === 'true';

  const stopNavigation = useCallback(() => {
    Speech.stop();
    etaEngineRef.current.reset();
    voiceEngineRef.current.reset();
    setEta(null);
    setLastVoiceCue(null);
    setTunnelPosition(null);
    tunnelAnchorRef.current = null;
    navigation.engine.setRoute([], []);
    navigation.engine.getOffRouteFSM().reset();
    navigation.engine.getLifecycleFSM().reset();
  }, [navigation.engine]);

  useEffect(() => {
    const manager = licenseManagerRef.current;
    if (!licenseKey) {
      licenseValidationRef.current = null;
      setLicenseStatus(manager.getStatus());
      if (runtimeDiagnosticsEnabled) {
        void collectLicenseRuntimeDiagnostics(undefined, {
          configuredIsDev,
          licenseStatus: manager.getStatus(),
          proEnabled: manager.isProEnabled(),
          daysToExpiry: null,
          packageVersions: navCorePackageVersions,
        }).then(
          (diagnostics) =>
            console.info(
              `[navigation-poc] Licence runtime metadata: ${JSON.stringify(diagnostics)}`,
            ),
          () => console.error('[navigation-poc] Licence runtime metadata collection failed.'),
        );
      }
      return;
    }

    if (licenseValidationRef.current?.key !== licenseKey) {
      licenseValidationRef.current = {
        key: licenseKey,
        promise: manager.validate(licenseKey),
      };
    }

    let active = true;
    void licenseValidationRef.current.promise.then(
      (status) => {
        if (active) {
          setLicenseStatus(status);
          const payload = manager.getPayload();
          const daysToExpiry =
            payload?.exp == null ? null : Math.floor((payload.exp - Date.now()) / 86_400_000);
          if (runtimeDiagnosticsEnabled) {
            void collectLicenseRuntimeDiagnostics(licenseKey, {
              configuredIsDev,
              licenseStatus: status,
              proEnabled: manager.isProEnabled(),
              daysToExpiry,
              packageVersions: navCorePackageVersions,
            }).then(
              (diagnostics) =>
                console.info(
                  `[navigation-poc] Licence runtime metadata: ${JSON.stringify(diagnostics)}`,
                ),
              () => console.error('[navigation-poc] Licence runtime metadata collection failed.'),
            );
          }
        }
      },
      () => {
        if (active) {
          console.error('[navigation-poc] Public NavCore licence validation failed.');
          setLicenseStatus(manager.getStatus());
        }
      },
    );

    return () => {
      active = false;
    };
  }, [configuredIsDev, licenseKey, runtimeDiagnosticsEnabled]);

  return {
    ...navigation,
    licenseStatus,
    isProEnabled: licenseManager.isProEnabled(),
    isTunnelMode: tunnelPosition !== null,
    tunnelPosition,
    eta,
    voiceEnabled,
    setVoiceEnabled,
    lastVoiceCue,
    stopNavigation,
    startAtomicSession,
    startAtomicSessionFor,
  };
}
