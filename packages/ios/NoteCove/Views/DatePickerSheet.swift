//
//  DatePickerSheet.swift
//  NoteCove
//
//  Date picker sheet for selecting dates in the editor.
//

import SwiftUI

struct DatePickerSheet: View {
    @Environment(\.dismiss) var dismiss

    let initialDate: Date?
    let onDateSelected: (Date) -> Void

    @State private var selectedDate: Date

    init(initialDate: Date? = nil, onDateSelected: @escaping (Date) -> Void) {
        self.initialDate = initialDate
        self.onDateSelected = onDateSelected
        _selectedDate = State(initialValue: initialDate ?? Date())
    }

    var body: some View {
        NavigationView {
            VStack(spacing: 0) {
                // Quick action buttons
                HStack(spacing: 12) {
                    Button {
                        selectedDate = Date()
                    } label: {
                        Text("Today")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(Color(uiColor: .systemGray5))
                            .cornerRadius(8)
                    }
                    .accessibilityLabel("Today")
                    .accessibilityHint("Sets the date to today")

                    Button {
                        selectedDate = Calendar.current.date(byAdding: .day, value: 1, to: Date()) ?? Date()
                    } label: {
                        Text("Tomorrow")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(Color(uiColor: .systemGray5))
                            .cornerRadius(8)
                    }
                    .accessibilityLabel("Tomorrow")
                    .accessibilityHint("Sets the date to tomorrow")
                }
                .padding()

                Divider()

                // Date picker
                DatePicker(
                    "Select Date",
                    selection: $selectedDate,
                    displayedComponents: [.date]
                )
                .datePickerStyle(.graphical)
                .padding()

                Spacer()
            }
            .navigationTitle("Select Date")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        dismiss()
                    }
                }

                ToolbarItem(placement: .confirmationAction) {
                    Button("Select") {
                        onDateSelected(selectedDate)
                        dismiss()
                    }
                    .fontWeight(.semibold)
                    .accessibilityLabel("Select date")
                    .accessibilityHint("Confirms the selected date")
                }
            }
        }
    }
}

#Preview {
    DatePickerSheet { date in
        print("Selected date: \(date)")
    }
}
