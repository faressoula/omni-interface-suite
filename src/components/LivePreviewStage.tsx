import React, { useState } from 'react';
import { ResolvedTokenSet, TokenGuardrailIssue } from '../state/tokenGenerator';

interface LivePreviewStageProps {
  moduleId: string;
  tokens: ResolvedTokenSet;
  issues: TokenGuardrailIssue[];
}

export const LivePreviewStage: React.FC<LivePreviewStageProps> = ({
  moduleId,
  tokens,
  issues,
}) => {
  const [activePin, setActivePin] = useState<number>(1);
  const isMobile = tokens.surface === 'mobile';
  const hasError = issues.some((i) => i.severity === 'error');

  const containerStyle: React.CSSProperties = {
    backgroundColor: '#111214',
    border: `1px solid ${hasError ? 'rgba(239, 68, 68, 0.55)' : 'rgba(255, 255, 255, 0.1)'}`,
    borderRadius: '14px',
    padding: `${tokens.paddingPx}px`,
    display: 'flex',
    flexDirection: 'column',
    gap: `${tokens.gapPx}px`,
    transition: 'all 220ms cubic-bezier(0.22, 1, 0.36, 1)',
    boxShadow: hasError ? '0 0 0 1px rgba(239, 68, 68, 0.25)' : 'none',
  };

  const titleStyle: React.CSSProperties = {
    margin: 0,
    fontSize: `${tokens.titleFontSizePx}px`,
    fontWeight: 700,
    letterSpacing: '-0.02em',
    color: '#f5f5f7',
    lineHeight: 1.25,
  };

  const bodyStyle: React.CSSProperties = {
    margin: 0,
    fontSize: `${tokens.bodyFontSizePx}px`,
    color: '#a1a1aa',
    lineHeight: 1.5,
  };

  return (
    <section aria-label="Live Token-Driven Component Stage" style={containerStyle}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          paddingBottom: '10px',
          fontFamily: 'var(--omni-font-mono)',
          fontSize: '11px',
          color: '#98989d',
        }}
      >
        <span>LIVE_COMPONENT_STAGE // {moduleId.toUpperCase()}</span>
        <span style={{ color: '#70AAB3' }}>
          pad:{tokens.paddingPx}px • gap:{tokens.gapPx}px • body:{tokens.bodyFontSizePx}px
        </span>
      </div>

      {moduleId === 'mod-01' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isMobile ? '1fr' : '1.15fr 1fr',
            gap: `${tokens.gapPx}px`,
            alignItems: 'center',
          }}
        >
          <div
            style={{
              background: 'linear-gradient(135deg, #1f2428 0%, #14171a 100%)',
              border: '1px solid rgba(112, 170, 179, 0.28)',
              borderRadius: '10px',
              minHeight: isMobile ? '130px' : '176px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'var(--omni-font-mono)',
              fontSize: '11px',
              color: '#70AAB3',
            }}
          >
            [16:9 PRODUCT MEDIA CANVAS]
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: `${Math.max(8, tokens.gapPx - 4)}px` }}>
            <span
              style={{
                fontFamily: 'var(--omni-font-mono)',
                fontSize: '11px',
                color: '#70AAB3',
                textTransform: 'uppercase',
              }}
            >
              Flagship Series • Dual-Zone Control
            </span>
            <h3 style={titleStyle}>Precision Thermal Regulation Built for Daily Recovery</h3>
            <p style={bodyStyle}>
              Maintains target temperature within ±0.5°F with whisper-quiet circulation and rapid
              insulated heat retention.
            </p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '4px' }}>
              <span
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  backgroundColor: '#70AAB3',
                  color: '#0b0c0d',
                  fontSize: `${tokens.bodyFontSizePx}px`,
                  fontWeight: 600,
                }}
              >
                Compare Specs
              </span>
              <span
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.14)',
                  color: '#f5f5f7',
                  fontSize: `${tokens.bodyFontSizePx}px`,
                }}
              >
                Dimensions
              </span>
            </div>
          </div>
        </div>
      )}

      {moduleId === 'mod-02' && (
        <div style={{ overflowX: 'auto' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: `${tokens.bodyFontSizePx}px`,
              textAlign: 'left',
            }}
          >
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.12)', color: '#98989d' }}>
                <th style={{ padding: '8px 6px' }}>Specification</th>
                <th style={{ padding: '8px 6px', color: '#70AAB3' }}>Core Pro</th>
                <th style={{ padding: '8px 6px' }}>Studio Max</th>
                {!isMobile && <th style={{ padding: '8px 6px' }}>Commercial XL</th>}
              </tr>
            </thead>
            <tbody style={{ color: '#e5e5ea' }}>
              <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                <td style={{ padding: '8px 6px', color: '#98989d' }}>Thermal Range</td>
                <td style={{ padding: '8px 6px' }}>37°F – 104°F</td>
                <td style={{ padding: '8px 6px' }}>35°F – 104°F</td>
                {!isMobile && <td style={{ padding: '8px 6px' }}>34°F – 104°F</td>}
              </tr>
              <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                <td style={{ padding: '8px 6px', color: '#98989d' }}>Footprint</td>
                <td style={{ padding: '8px 6px' }}>68 × 32 in</td>
                <td style={{ padding: '8px 6px' }}>78 × 36 in</td>
                {!isMobile && <td style={{ padding: '8px 6px' }}>86 × 42 in</td>}
              </tr>
              <tr>
                <td style={{ padding: '8px 6px', color: '#98989d' }}>Power Draw</td>
                <td style={{ padding: '8px 6px' }}>120V / 15A</td>
                <td style={{ padding: '8px 6px' }}>120V / 20A</td>
                {!isMobile && <td style={{ padding: '8px 6px' }}>240V / 30A</td>}
              </tr>
            </tbody>
          </table>
          {isMobile && (
            <div
              style={{
                marginTop: '8px',
                fontFamily: 'var(--omni-font-mono)',
                fontSize: '11px',
                color: '#fbbf24',
              }}
            >
              * Mobile surface auto-collapsed 4th column to preserve {tokens.bodyFontSizePx}px legibility floor.
            </div>
          )}
        </div>
      )}

      {moduleId === 'mod-03' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: `${tokens.gapPx}px` }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {[
              { id: 1, label: '01 • Filtration Core', detail: '20-micron pleated cartridge with tool-free top access.' },
              { id: 2, label: '02 • Insulated Lid', detail: 'High-density thermal lock reduces standby draw by 34%.' },
              { id: 3, label: '03 • Control Interface', detail: 'Capacitive touch bezel calibrated for wet-hand operation.' },
            ].map((pin) => (
              <button
                key={pin.id}
                onClick={() => setActivePin(pin.id)}
                style={{
                  padding: '8px 12px',
                  minHeight: '44px',
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: activePin === pin.id ? '#70AAB3' : 'rgba(255,255,255,0.12)',
                  backgroundColor: activePin === pin.id ? 'rgba(112, 170, 179, 0.16)' : '#1d1d1f',
                  color: activePin === pin.id ? '#70AAB3' : '#f5f5f7',
                  fontSize: `${tokens.bodyFontSizePx}px`,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {pin.label}
              </button>
            ))}
          </div>
          <div
            style={{
              backgroundColor: '#1d1d1f',
              borderRadius: '10px',
              padding: `${Math.max(12, tokens.paddingPx - 4)}px`,
            }}
          >
            <h4 style={{ ...titleStyle, fontSize: `${tokens.titleFontSizePx - 1}px`, marginBottom: '4px' }}>
              {activePin === 1
                ? 'Filtration Core'
                : activePin === 2
                ? 'Insulated Thermal Lid'
                : 'Capacitive Control Interface'}
            </h4>
            <p style={bodyStyle}>
              {activePin === 1
                ? '20-micron pleated cartridge with tool-free top access and automated UV sanitation cycle.'
                : activePin === 2
                ? 'High-density tapered thermal cover reduces standby energy draw by 34% across outdoor installations.'
                : 'Sealed capacitive touch bezel calibrated for wet-hand response and low-glare outdoor legibility.'}
            </p>
          </div>
        </div>
      )}

      {moduleId === 'mod-04' && (
        <div
          style={{
            maxWidth: '600px',
            margin: '0 auto',
            width: '100%',
            backgroundColor: '#18191c',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '10px',
            padding: `${tokens.paddingPx}px`,
            display: 'flex',
            flexDirection: 'column',
            gap: `${tokens.gapPx}px`,
          }}
        >
          <div style={{ fontFamily: 'var(--omni-font-mono)', fontSize: '11px', color: '#70AAB3' }}>
            MJML_EMAIL_BLOCK // 600PX_CONTAINER
          </div>
          <h3 style={titleStyle}>Private Booth Walkthrough — Booth 55223</h3>
          <p style={bodyStyle}>
            Experience the 2027 commercial wellness lineup live on the show floor. Reserve a 20-minute
            guided engineering and merchandising walkthrough.
          </p>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr',
              gap: `${tokens.gapPx}px`,
            }}
          >
            <div style={{ backgroundColor: '#111214', padding: '10px', borderRadius: '8px' }}>
              <div style={{ fontSize: '11px', color: '#98989d' }}>DATES</div>
              <div style={{ fontSize: `${tokens.bodyFontSizePx}px`, fontWeight: 600, color: '#f5f5f7' }}>
                Jan 6–9, 2027
              </div>
            </div>
            <div style={{ backgroundColor: '#111214', padding: '10px', borderRadius: '8px' }}>
              <div style={{ fontSize: '11px', color: '#98989d' }}>LOCATION</div>
              <div style={{ fontSize: `${tokens.bodyFontSizePx}px`, fontWeight: 600, color: '#f5f5f7' }}>
                Venetian Expo • Halls A–D
              </div>
            </div>
          </div>
          <div
            style={{
              textAlign: 'center',
              padding: '10px 14px',
              borderRadius: '8px',
              backgroundColor: '#70AAB3',
              color: '#0b0c0d',
              fontWeight: 700,
              fontSize: `${tokens.bodyFontSizePx}px`,
              width: isMobile ? '100%' : 'fit-content',
            }}
          >
            Book a Booth Walkthrough
          </div>
        </div>
      )}
    </section>
  );
};