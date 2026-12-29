import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

struct AvatarView: View {
    let urlString: String?
    let name: String
    let initials: String
    var size: CGFloat = 40

    var body: some View {
        Group {
            #if canImport(UIKit)
            if let dataURI = urlString, dataURI.hasPrefix("data:image/"),
               let comma = dataURI.firstIndex(of: ","),
               let raw = Data(base64Encoded: String(dataURI[dataURI.index(after: comma)...])),
               let uiImage = UIImage(data: raw) {
                Image(uiImage: uiImage)
                    .resizable()
                    .scaledToFill()
            } else if let urlString, let url = URL(string: urlString), url.scheme == "https" {
                AsyncImage(url: url) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    fallback
                }
            } else {
                fallback
            }
            #else
            fallback
            #endif
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(Circle().stroke(MeetleTheme.line, lineWidth: 1))
        .accessibilityLabel(name)
    }

    private var fallback: some View {
        ZStack {
            Circle().fill(MeetleTheme.accentSoft)
            Text(initials.prefix(2).uppercased())
                .font(.system(size: size * 0.36, weight: .bold))
                .foregroundStyle(MeetleTheme.accent)
        }
    }
}

#if canImport(UIKit)
enum AvatarImageCompressor {
    static func compressToDataURI(_ data: Data, maxDimension: CGFloat = 256) -> String? {
        guard let image = UIImage(data: data) else { return nil }
        let size = image.size
        let side = min(size.width, size.height)
        guard side > 0 else { return nil }
        let cropRect = CGRect(
            x: (size.width - side) / 2,
            y: (size.height - side) / 2,
            width: side,
            height: side
        )
        guard let cg = image.cgImage?.cropping(to: CGRect(
            x: cropRect.origin.x * image.scale,
            y: cropRect.origin.y * image.scale,
            width: cropRect.width * image.scale,
            height: cropRect.height * image.scale
        )) else { return nil }
        let cropped = UIImage(cgImage: cg)
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: maxDimension, height: maxDimension))
        let resized = renderer.image { _ in
            cropped.draw(in: CGRect(origin: .zero, size: CGSize(width: maxDimension, height: maxDimension)))
        }
        guard let jpeg = resized.jpegData(compressionQuality: 0.82) else { return nil }
        return "data:image/jpeg;base64,\(jpeg.base64EncodedString())"
    }
}
#endif
