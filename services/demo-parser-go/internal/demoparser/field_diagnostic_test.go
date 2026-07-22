package demoparser

import (
	"testing"

	st "github.com/markus-wa/demoinfocs-golang/v5/pkg/demoinfocs/sendtables"
)

type diagnosticPropertyReader map[string]st.PropertyValue

func (r diagnosticPropertyReader) PropertyValue(name string) (st.PropertyValue, bool) {
	v, ok := r[name]
	return v, ok
}

func TestOptionalDiagnosticPropertiesAreReadSafely(t *testing.T) {
	r := diagnosticPropertyReader{"m_bSpotted": {Any: true}, "m_bSpottedByMask.0000": {Any: uint64(5)}, "m_bSpottedByMask.0001": {Any: uint64(2)}, "m_flFlashDuration": {Any: float32(3.25)}, "m_flFlashMaxAlpha": {Any: float32(180)}}
	spotted, path := boolProperty(r, fieldDiagnosticCandidates["spotted"])
	if spotted == nil || !*spotted || path != "m_bSpotted" {
		t.Fatalf("spotted=%v path=%q", spotted, path)
	}
	mask0, _ := uintProperty(r, fieldDiagnosticCandidates["mask0"])
	mask1, _ := uintProperty(r, fieldDiagnosticCandidates["mask1"])
	if mask0 == nil || mask1 == nil || *mask0 != 5 || *mask1 != 2 {
		t.Fatalf("masks=%v/%v", mask0, mask1)
	}
	duration, _ := floatProperty(r, fieldDiagnosticCandidates["flashDuration"])
	alpha, _ := floatProperty(r, fieldDiagnosticCandidates["flashMaxAlpha"])
	if duration == nil || alpha == nil || *duration == *alpha {
		t.Fatalf("duration=%v alpha=%v", duration, alpha)
	}
}

func TestMissingOrWrongTypeDiagnosticPropertyDoesNotPanic(t *testing.T) {
	if value, path := boolProperty(diagnosticPropertyReader{}, fieldDiagnosticCandidates["spotted"]); value != nil || path != "" {
		t.Fatal("missing property should be unavailable")
	}
	if value, path := uintProperty(diagnosticPropertyReader{"m_bSpottedByMask.0000": {Any: "wrong"}}, fieldDiagnosticCandidates["mask0"]); value != nil || path != "" {
		t.Fatal("wrong type should be unavailable")
	}
}

func TestMaskDecodesMultipleObserversAndMatchesBitLookup(t *testing.T) {
	mask0, mask1 := uint64((1<<1)|(1<<7)), uint64(1<<2)
	for _, entityID := range []int{2, 8, 35} {
		spotted, ok := spottedFromMasks(mask0, mask1, entityID)
		if !ok || !spotted {
			t.Fatalf("entity %d missing", entityID)
		}
	}
	if spotted, _ := spottedFromMasks(mask0, mask1, 3); spotted {
		t.Fatal("un-set observer bit decoded as spotted")
	}
}
