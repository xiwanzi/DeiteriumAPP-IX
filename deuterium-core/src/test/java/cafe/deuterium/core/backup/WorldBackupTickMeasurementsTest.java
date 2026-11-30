package cafe.deuterium.core.backup;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.stream.LongStream;
import org.junit.jupiter.api.Test;

class WorldBackupTickMeasurementsTest {
    @Test
    void usesNearestRankForTickDurationPercentiles() {
        long[] sortedTicks = LongStream.rangeClosed(1, 100).map(tick -> tick * 1_000).toArray();
        assertEquals(95_000, WorldBackupTickMeasurements.percentile(sortedTicks, 95));
        assertEquals(99_000, WorldBackupTickMeasurements.percentile(sortedTicks, 99));
        assertEquals(50_000, WorldBackupTickMeasurements.percentile(new long[] {50_000}, 99));
        assertEquals(-1, WorldBackupTickMeasurements.percentile(new long[0], 95));
    }
}
