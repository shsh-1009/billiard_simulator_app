use std::cell::RefCell;

thread_local! {
    static POINTS: RefCell<[[f64; 4]; 4]> = const { RefCell::new([[0.0; 4]; 4]) };
    static COEFFICIENTS: RefCell<[f64; 8]> = const { RefCell::new([0.0; 8]) };
}

#[no_mangle]
pub extern "C" fn set_point(index: usize, x: f64, y: f64, u: f64, v: f64) {
    POINTS.with(|points| points.borrow_mut()[index] = [x, y, u, v]);
}

#[no_mangle]
pub extern "C" fn solve() -> bool {
    let mut matrix = [[0.0; 9]; 8];
    POINTS.with(|points| {
        for (index, &[x, y, u, v]) in points.borrow().iter().enumerate() {
            matrix[index * 2] = [x, y, 1.0, 0.0, 0.0, 0.0, -u * x, -u * y, u];
            matrix[index * 2 + 1] = [0.0, 0.0, 0.0, x, y, 1.0, -v * x, -v * y, v];
        }
    });

    for column in 0..8 {
        let mut pivot = column;
        for row in column + 1..8 {
            if matrix[row][column].abs() > matrix[pivot][column].abs() {
                pivot = row;
            }
        }
        let divisor = matrix[pivot][column];
        if !divisor.is_finite() || divisor.abs() < 1e-10 {
            return false;
        }
        matrix.swap(column, pivot);
        for value in &mut matrix[column][column..] {
            *value /= divisor;
        }
        let row_values = matrix[column];
        for (row, values) in matrix.iter_mut().enumerate() {
            if row != column {
                let factor = values[column];
                for index in column..9 {
                    values[index] -= factor * row_values[index];
                }
            }
        }
    }
    COEFFICIENTS.with(|values| {
        *values.borrow_mut() = matrix.map(|row| row[8]);
    });
    true
}

#[no_mangle]
pub extern "C" fn coefficient(index: usize) -> f64 {
    COEFFICIENTS.with(|values| values.borrow()[index])
}
