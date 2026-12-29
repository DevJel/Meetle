import SwiftUI

enum MeetleTheme {
    static let background = Color(light: Color(hex: 0xF4F6F2), dark: Color(hex: 0x0D120F))
    static let surface = Color(light: Color(hex: 0xFFFFFF), dark: Color(hex: 0x161D18))
    static let surface2 = Color(light: Color(hex: 0xEEF2EC), dark: Color(hex: 0x1E2821))
    static let ink = Color(light: Color(hex: 0x101613), dark: Color(hex: 0xEEF4EE))
    static let muted = Color(light: Color(hex: 0x66706A), dark: Color(hex: 0x9AA79D))
    static let line = Color(light: Color(hex: 0xE2E8E0), dark: Color(hex: 0x27332A))
    static let accent = Color(light: Color(hex: 0x0C7A5C), dark: Color(hex: 0x2FBF8F))
    static let accentInk = Color(light: Color.white, dark: Color(hex: 0x06231A))
    static let accentSoft = Color(light: Color(hex: 0xE2F2EA), dark: Color(hex: 0x173528))
    static let gold = Color(light: Color(hex: 0xC99A2E), dark: Color(hex: 0xE0B84F))
    static let danger = Color(light: Color(hex: 0xC0392B), dark: Color(hex: 0xFF7A6B))

    static let cardRadius: CGFloat = 16
    static let controlRadius: CGFloat = 12
}

extension Color {
    init(hex: UInt32, alpha: Double = 1.0) {
        let r = Double((hex >> 16) & 0xFF) / 255.0
        let g = Double((hex >> 8) & 0xFF) / 255.0
        let b = Double(hex & 0xFF) / 255.0
        self.init(.sRGB, red: r, green: g, blue: b, opacity: alpha)
    }

    init(hexString: String, fallback: Color = MeetleTheme.accent) {
        let cleaned = hexString.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var value: UInt64 = 0
        guard Scanner(string: cleaned).scanHexInt64(&value), cleaned.count == 6 else {
            self = fallback
            return
        }
        self.init(hex: UInt32(value))
    }

    init(light: Color, dark: Color) {
        #if canImport(UIKit)
        self.init(UIColor { traits in
            traits.userInterfaceStyle == .dark ? UIColor(dark) : UIColor(light)
        })
        #else
        self = light
        #endif
    }
}

struct MeetleCardModifier: ViewModifier {
    var borderColor: Color = MeetleTheme.line
    var background: Color = MeetleTheme.surface
    var padding: CGFloat = 16

    func body(content: Content) -> some View {
        content
            .padding(padding)
            .background(background, in: RoundedRectangle(cornerRadius: MeetleTheme.cardRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: MeetleTheme.cardRadius, style: .continuous)
                    .stroke(borderColor, lineWidth: 1)
            )
    }
}

extension View {
    func meetleCard(
        borderColor: Color = MeetleTheme.line,
        background: Color = MeetleTheme.surface,
        padding: CGFloat = 16
    ) -> some View {
        modifier(MeetleCardModifier(borderColor: borderColor, background: background, padding: padding))
    }
}
