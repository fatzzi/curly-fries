import '@testing-library/react-native/matchers';

import { setLogSink } from '@/lib/logger';

// Mappers log dropped items on purpose; keep test output clean. Tests that assert on logging
// can install their own sink with setLogSink.
setLogSink(() => {});

// Per-feature mocks (SecureStore, ...) arrive with their phases.
