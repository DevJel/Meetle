import SwiftUI

struct AdminView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss

    enum Tab: String, CaseIterable { case team = "Team", workspaces = "Workspaces", audit = "Audit" }

    @State private var tab: Tab = .team
    @State private var inviteEmail = ""
    @State private var inviteRole: UserRole = .host
    @State private var newOrgName = ""

    var body: some View {
        VStack(spacing: 0) {
            Picker("Admin", selection: $tab) {
                ForEach(Tab.allCases, id: \.self) { t in
                    Text(t.rawValue).tag(t)
                }
            }
            .pickerStyle(.segmented)
            .padding()

            List {
                switch tab {
                case .team:
                    if store.activeRole?.canInviteTeam == true {
                        Section("Invite member") {
                            TextField("teammate@company.com", text: $inviteEmail)
                                .textInputAutocapitalization(.never)
                                .keyboardType(.emailAddress)
                            Picker("Role", selection: $inviteRole) {
                                ForEach(UserRole.allCases.filter { store.activeRole?.canAssignSuperAdmin == true || $0 != .superAdmin }) { role in
                                    Text(role.label).tag(role)
                                }
                            }
                            Button("Send invite") {
                                Task {
                                    do {
                                        let res = try await store.api.inviteMember(email: inviteEmail, role: inviteRole)
                                        store.teamInvites.insert(res.invite, at: 0)
                                        inviteEmail = ""
                                        store.showToast("Invite sent")
                                    } catch {
                                        store.showToast(error.localizedDescription)
                                    }
                                }
                            }
                            .disabled(inviteEmail.isEmpty)
                        }
                    }

                    Section("Members (\(store.teamMembers.count))") {
                        ForEach(store.teamMembers) { member in
                            HStack(spacing: 12) {
                                AvatarView(urlString: member.avatarUrl, name: member.name, initials: member.initials, size: 36)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(member.name).font(.subheadline.weight(.bold))
                                    Text(member.email).font(.caption).foregroundStyle(MeetleTheme.muted)
                                }
                                Spacer()
                                Text(member.role.label)
                                    .font(.caption2.weight(.bold))
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 4)
                                    .background(MeetleTheme.accentSoft, in: Capsule())
                                    .foregroundStyle(MeetleTheme.accent)
                            }
                        }
                    }

                case .workspaces:
                    if store.activeRole?.canCreateTenant == true {
                        Section("Create workspace") {
                            TextField("Workspace name", text: $newOrgName)
                            Button("Create") {
                                Task {
                                    do {
                                        let res = try await store.api.createTenant(name: newOrgName, plan: "business")
                                        store.tenants.append(res.tenant)
                                        newOrgName = ""
                                        store.showToast("Workspace created")
                                    } catch {
                                        store.showToast(error.localizedDescription)
                                    }
                                }
                            }
                            .disabled(newOrgName.trimmingCharacters(in: .whitespaces).isEmpty)
                        }
                    }
                    Section("Accessible workspaces") {
                        ForEach(store.tenants) { tenant in
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(tenant.name).font(.subheadline.weight(.bold))
                                    Text("/\(tenant.slug) · \(tenant.plan.uppercased())")
                                        .font(.caption)
                                        .foregroundStyle(MeetleTheme.muted)
                                }
                                Spacer()
                                if tenant.id == store.activeTenant?.id {
                                    Text("Active")
                                        .font(.caption2.weight(.bold))
                                        .foregroundStyle(MeetleTheme.accent)
                                } else {
                                    Button("Switch") {
                                        Task { await store.switchTenant(tenant.id) }
                                    }
                                    .font(.caption.weight(.bold))
                                }
                            }
                        }
                    }

                case .audit:
                    if store.auditLogs.isEmpty {
                        Text("No audit entries recorded yet.")
                            .foregroundStyle(MeetleTheme.muted)
                    } else {
                        ForEach(store.auditLogs) { entry in
                            VStack(alignment: .leading, spacing: 4) {
                                Text(entry.action)
                                    .font(.caption.monospaced().weight(.bold))
                                    .foregroundStyle(MeetleTheme.accent)
                                Text(entry.summary).font(.caption)
                                Text(entry.actorEmail).font(.caption2).foregroundStyle(MeetleTheme.muted)
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("Admin Console")
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Done") { dismiss() }
            }
        }
        .task { await store.loadAdminData() }
    }
}
