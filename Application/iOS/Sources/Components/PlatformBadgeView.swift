import SwiftUI

struct MeetleLogoMark: View {
    var size: CGFloat = 28

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.28, style: .continuous)
                .fill(MeetleTheme.accent)
                .frame(width: size, height: size)
            Path { path in
                let s = size
                path.move(to: CGPoint(x: s * 0.25, y: s * 0.72))
                path.addLine(to: CGPoint(x: s * 0.25, y: s * 0.28))
                path.addLine(to: CGPoint(x: s * 0.50, y: s * 0.56))
                path.addLine(to: CGPoint(x: s * 0.75, y: s * 0.28))
                path.addLine(to: CGPoint(x: s * 0.75, y: s * 0.72))
            }
            .stroke(MeetleTheme.accentInk, style: StrokeStyle(lineWidth: size * 0.11, lineCap: .round, lineJoin: .round))
            .frame(width: size, height: size)
        }
    }
}

struct PlatformBadgeView: View {
    let platform: PlatformId
    var compact: Bool = false

    var body: some View {
        let color = Color(hex: platform.hexColor)
        HStack(spacing: 5) {
            Image(systemName: platform.sfSymbol)
                .font(.system(size: compact ? 10 : 12, weight: .bold))
            Text(compact ? platform.shortLabel : platform.label)
                .font(.system(size: compact ? 11 : 12, weight: .semibold))
                .lineLimit(1)
        }
        .foregroundStyle(color)
        .padding(.horizontal, compact ? 8 : 10)
        .padding(.vertical, compact ? 4 : 5)
        .background(color.opacity(0.12), in: Capsule())
    }
}

struct PlatformMonogramView: View {
    let platform: PlatformId
    var size: CGFloat = 38

    var body: some View {
        let color = Color(hex: platform.hexColor)
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.28, style: .continuous)
                .fill(color.opacity(0.14))
                .frame(width: size, height: size)
            Image(systemName: platform.sfSymbol)
                .font(.system(size: size * 0.44, weight: .bold))
                .foregroundStyle(color)
        }
    }
}
