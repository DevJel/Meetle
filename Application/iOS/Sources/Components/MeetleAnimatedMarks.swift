import SwiftUI

struct MeetleAnimatedLoaderView: View {
    var message: String = "Loading workspace…"
    @State private var spinning = false
    @State private var pulsing = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(spacing: 14) {
            ZStack {
                Circle()
                    .stroke(MeetleTheme.accent.opacity(0.22), lineWidth: 2.5)
                    .frame(width: 56, height: 56)
                    .scaleEffect(pulsing && !reduceMotion ? 1.18 : 1.0)
                    .opacity(pulsing && !reduceMotion ? 0.35 : 0.85)

                Circle()
                    .trim(from: 0.08, to: 0.72)
                    .stroke(
                        MeetleTheme.accent,
                        style: StrokeStyle(lineWidth: 3.5, lineCap: .round)
                    )
                    .frame(width: 44, height: 44)
                    .rotationEffect(.degrees(spinning && !reduceMotion ? 360 : 0))

                Circle()
                    .fill(MeetleTheme.accent)
                    .frame(width: 10, height: 10)
            }
            .onAppear {
                guard !reduceMotion else { return }
                withAnimation(.linear(duration: 1.05).repeatForever(autoreverses: false)) {
                    spinning = true
                }
                withAnimation(.easeInOut(duration: 1.4).repeatForever(autoreverses: true)) {
                    pulsing = true
                }
            }

            Text(message)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(MeetleTheme.muted)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 28)
    }
}

struct MeetleSuccessCheckView: View {
    var size: CGFloat = 56
    @State private var trimProgress: CGFloat = 0
    @State private var popScale: CGFloat = 0.85
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            Circle()
                .fill(MeetleTheme.accentSoft)
            Circle()
                .stroke(MeetleTheme.accent.opacity(0.35), lineWidth: 2)
            Path { path in
                let w = size
                let h = size
                path.move(to: CGPoint(x: w * 0.28, y: h * 0.52))
                path.addLine(to: CGPoint(x: w * 0.44, y: h * 0.67))
                path.addLine(to: CGPoint(x: w * 0.74, y: h * 0.35))
            }
            .trim(from: 0, to: reduceMotion ? 1 : trimProgress)
            .stroke(
                MeetleTheme.accent,
                style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round)
            )
        }
        .frame(width: size, height: size)
        .scaleEffect(reduceMotion ? 1 : popScale)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.spring(response: 0.38, dampingFraction: 0.72)) {
                popScale = 1
            }
            withAnimation(.easeOut(duration: 0.45).delay(0.08)) {
                trimProgress = 1
            }
        }
    }
}

struct MeetleEmptyCalendarView: View {
    var title: String
    var subtitle: String
    var actionTitle: String? = nil
    var action: (() -> Void)? = nil
    @State private var floating = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: 16)
                    .fill(MeetleTheme.accentSoft.opacity(0.6))
                    .frame(width: 68, height: 62)
                VStack(spacing: 5) {
                    RoundedRectangle(cornerRadius: 3)
                        .fill(MeetleTheme.accent)
                        .frame(width: 44, height: 9)
                    HStack(spacing: 5) {
                        ForEach(0..<3, id: \.self) { _ in
                            RoundedRectangle(cornerRadius: 2)
                                .fill(MeetleTheme.muted.opacity(0.35))
                                .frame(width: 11, height: 8)
                        }
                    }
                    HStack(spacing: 5) {
                        RoundedRectangle(cornerRadius: 2)
                            .fill(MeetleTheme.accent.opacity(0.75))
                            .frame(width: 11, height: 8)
                        ForEach(0..<2, id: \.self) { _ in
                            RoundedRectangle(cornerRadius: 2)
                                .fill(MeetleTheme.muted.opacity(0.25))
                                .frame(width: 11, height: 8)
                        }
                    }
                }
            }
            .offset(y: floating && !reduceMotion ? -4 : 0)
            .onAppear {
                guard !reduceMotion else { return }
                withAnimation(.easeInOut(duration: 2.2).repeatForever(autoreverses: true)) {
                    floating = true
                }
            }

            Text(title)
                .font(.headline.weight(.bold))
                .foregroundStyle(MeetleTheme.ink)
            Text(subtitle)
                .font(.caption)
                .foregroundStyle(MeetleTheme.muted)
                .multilineTextAlignment(.center)

            if let actionTitle, let action {
                Button(actionTitle, action: action)
                    .font(.subheadline.weight(.semibold))
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                    .background(MeetleTheme.accent, in: RoundedRectangle(cornerRadius: 10))
                    .foregroundStyle(MeetleTheme.accentInk)
            }
        }
        .frame(maxWidth: .infinity)
        .meetleCard(padding: 28)
    }
}

struct MeetleErrorBannerView: View {
    var title: String = "Unable to sync"
    var message: String
    var onRetry: (() -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                ZStack {
                    RoundedRectangle(cornerRadius: 10)
                        .fill(MeetleTheme.danger.opacity(0.14))
                        .frame(width: 36, height: 36)
                    Image(systemName: "exclamationmark.shield.fill")
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(MeetleTheme.danger)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(MeetleTheme.ink)
                    Text(message)
                        .font(.caption)
                        .foregroundStyle(MeetleTheme.muted)
                }
                Spacer()
            }
            if let onRetry {
                Button {
                    onRetry()
                } label: {
                    Label("Retry", systemImage: "arrow.clockwise")
                        .font(.caption.weight(.bold))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .background(MeetleTheme.surface, in: RoundedRectangle(cornerRadius: 8))
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(MeetleTheme.line))
                        .foregroundStyle(MeetleTheme.ink)
                }
            }
        }
        .meetleCard(borderColor: MeetleTheme.danger.opacity(0.45), background: MeetleTheme.danger.opacity(0.06), padding: 14)
    }
}
